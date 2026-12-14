import userEvent from '@testing-library/user-event';
import { screen, waitFor, within } from '@testing-library/vue';
import { WebContainer } from '@webcontainer/api';
import { useProjectStore } from '@/store';
import {
  createFakeWebContainer,
  FAKE_LOCKFILE,
  FAKE_PREVIEW_URL,
  type FakeProcessOptions,
} from '@/test-utils/mocks/web-container';
import { renderComponent } from '@/test-utils/render';
import { loadProjectDraft, saveProjectDraft } from '@/utils/project-draft';
import { resetWebContainer } from './hooks/use-web-container/boot';
import NextPage from './index.vue';

vi.mock('@webcontainer/api', () => ({ WebContainer: { boot: vi.fn() } }));
// jsdom 沒有 IndexedDB，草稿的讀寫以 mock 取代；預設沒有草稿
vi.mock('@/utils/project-draft', () => ({
  loadProjectDraft: vi.fn(() => Promise.resolve(null)),
  saveProjectDraft: vi.fn(() => Promise.resolve()),
}));

interface SetupOptions {
  /** 文件是否處於 cross-origin isolation（jsdom 預設沒有這個全域） */
  isolated?: boolean;
  processes?: Record<string, FakeProcessOptions>;
}

function setup({ isolated = true, processes }: SetupOptions = {}) {
  const fake = createFakeWebContainer({ 'pnpm dev': { exit: new Promise<number>(() => {}) }, ...processes });

  vi.stubGlobal('crossOriginIsolated', isolated);
  vi.mocked(WebContainer.boot).mockResolvedValue(fake.container as unknown as WebContainer);

  return { ...fake, ...renderComponent(NextPage), webContainer: fake.container, user: userEvent.setup() };
}

/** Monaco 自己也會放 role="alert" 的播報元素，預覽區的訊息要限定在這個區域內找 */
function getPreview() {
  return screen.getByRole('region', { name: 'Preview' });
}

describe('Next 頁面', () => {
  afterEach(() => {
    useProjectStore().setProject({ files: [], folders: [] });
    resetWebContainer();
    // 不用 unstubAllGlobals：它會連 vitest.setup 的 ResizeObserver 一起還原，Monaco 的自動排版需要它
    vi.stubGlobal('crossOriginIsolated', false);
    vi.clearAllMocks();
  });

  it('進入頁面後自動開機，dev server 啟動前顯示目前進度', async () => {
    setup();

    expect(await screen.findByText('Starting dev server…')).toBeInTheDocument();
    expect(screen.queryByTitle('Preview')).not.toBeInTheDocument();
  });

  it('專案為空時載入預設的 ES6 樣板，並把它寫入 WebContainer', async () => {
    const { webContainer } = setup();

    await screen.findByText('Starting dev server…');

    expect(useProjectStore().files.map(file => file.path)).toContain('src/counter.js');
    expect(webContainer.mount).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        'package.json': { file: { contents: expect.stringContaining('"dev": "vite"') } },
        src: { directory: expect.objectContaining({ 'main.js': expect.anything(), 'counter.js': expect.anything() }) },
      }),
    );
  });

  it('以檔案樹列出專案內容；瀏覽器不支援預覽時也一樣', async () => {
    setup({ isolated: false });

    expect(await screen.findByRole('treeitem', { name: 'counter.js' })).toBeInTheDocument();
    expect(screen.getByRole('treeitem', { name: 'package.json' })).toBeInTheDocument();
  });

  it('已有專案內容時沿用，不以樣板覆蓋', async () => {
    useProjectStore().setProject({ files: [{ path: 'package.json', content: '{}' }], folders: ['src'] });

    const { webContainer } = setup();

    await screen.findByText('Starting dev server…');

    expect(webContainer.mount).toHaveBeenCalledExactlyOnceWith({
      'package.json': { file: { contents: '{}' } },
      src: { directory: {} },
    });
  });

  it('有草稿時還原草稿，不載入預設樣板，並以草稿內容開機', async () => {
    vi.mocked(loadProjectDraft).mockResolvedValueOnce({
      files: [
        { path: 'package.json', content: '{}' },
        { path: 'draft.js', content: 'draft' },
      ],
      folders: [],
      openPaths: ['draft.js'],
      activePath: 'draft.js',
    });

    const { webContainer } = setup();

    expect(await screen.findByRole('tab', { name: 'draft.js', selected: true })).toBeInTheDocument();
    expect(screen.queryByRole('treeitem', { name: 'counter.js' })).not.toBeInTheDocument();

    await screen.findByText('Starting dev server…');

    expect(webContainer.mount).toHaveBeenCalledExactlyOnceWith({
      'package.json': { file: { contents: '{}' } },
      'draft.js': { file: { contents: 'draft' } },
    });
  });

  it('安裝完成後 lockfile 成為專案的檔案並存進草稿，但不寫回 WebContainer', async () => {
    const { webContainer } = setup();

    expect(await screen.findByRole('treeitem', { name: 'pnpm-lock.yaml' })).toBeInTheDocument();

    await waitFor(() => {
      expect(saveProjectDraft).toHaveBeenLastCalledWith(
        expect.objectContaining({
          files: expect.arrayContaining([{ path: 'pnpm-lock.yaml', content: FAKE_LOCKFILE }]),
        }),
      );
    });
    expect(webContainer.fs.writeFile).not.toHaveBeenCalled();
  });

  it('開機後在檔案樹新增的檔案會寫入 WebContainer', async () => {
    const { webContainer, user } = setup();

    await screen.findByText('Starting dev server…');
    await user.click(screen.getByRole('button', { name: 'New file in src' }));
    await user.type(await screen.findByRole('textbox', { name: 'New file name' }), 'components/Foo.vue{Enter}');

    await waitFor(() => expect(webContainer.fs.mkdir).toHaveBeenCalledWith('src/components', { recursive: true }));
    await waitFor(() => expect(webContainer.fs.writeFile).toHaveBeenCalledWith('src/components/Foo.vue', ''));
  });

  it('安裝期間顯示最新一段輸出', async () => {
    setup({ processes: { 'pnpm install': { chunks: ['Packages: +12\n'], exit: new Promise<number>(() => {}) } } });

    expect(await screen.findByText('Installing dependencies…')).toBeInTheDocument();
    expect(await screen.findByText('Packages: +12')).toBeInTheDocument();
  });

  it('dev server 就緒後，以 iframe 顯示預覽網址', async () => {
    const { emit } = setup();

    await screen.findByText('Starting dev server…');
    emit('server-ready', 5173, FAKE_PREVIEW_URL);

    expect(await screen.findByTitle('Preview')).toHaveAttribute('src', FAKE_PREVIEW_URL);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('瀏覽器不支援時顯示提示，且不嘗試開機', () => {
    setup({ isolated: false });

    expect(within(getPreview()).getByRole('alert')).toHaveTextContent('This browser cannot run the preview');
    expect(WebContainer.boot).not.toHaveBeenCalled();
    expect(screen.queryByTitle('Preview')).not.toBeInTheDocument();
  });

  it('失敗時顯示錯誤訊息，按下 Retry 後重新開機', async () => {
    const { user } = setup({ processes: { 'pnpm install': { exit: 1 } } });

    expect(await within(getPreview()).findByRole('alert')).toHaveTextContent('pnpm install');

    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(WebContainer.boot).toHaveBeenCalledTimes(2);
  });

  describe('切換樣板', () => {
    it('專案原樣未動時，選擇樣板直接取代整個專案並重新開機', async () => {
      const { webContainer, user } = setup();

      await screen.findByRole('treeitem', { name: 'pnpm-lock.yaml' });
      expect(screen.getByRole('button', { name: 'ES6', pressed: true })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Vue' }));

      expect(screen.queryByRole('button', { name: 'Replace' })).not.toBeInTheDocument();
      expect(await screen.findByRole('treeitem', { name: 'App.vue' })).toBeInTheDocument();
      expect(screen.queryByRole('treeitem', { name: 'counter.js' })).not.toBeInTheDocument();

      await waitFor(() => expect(WebContainer.boot).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(webContainer.teardown).toHaveBeenCalledTimes(1));
      await waitFor(() => {
        expect(webContainer.mount).toHaveBeenLastCalledWith(
          expect.objectContaining({
            'package.json': { file: { contents: expect.stringContaining('"vue"') } },
          }),
        );
      });
      expect(await screen.findByRole('button', { name: 'Vue', pressed: true })).toBeInTheDocument();
    });

    it('有未存檔的變更時先以彈窗確認；取消則專案與 WebContainer 都不動', async () => {
      const { webContainer, user } = setup();

      await screen.findByRole('treeitem', { name: 'pnpm-lock.yaml' });
      useProjectStore().createFile('src/extra.js', 'changed');

      await user.click(screen.getByRole('button', { name: 'React' }));
      await user.click(await screen.findByRole('button', { name: 'Cancel' }));

      expect(screen.getByRole('treeitem', { name: 'extra.js' })).toBeInTheDocument();
      expect(WebContainer.boot).toHaveBeenCalledTimes(1);
      expect(webContainer.teardown).not.toHaveBeenCalled();
    });

    it('確認後取代整個專案、關閉所有分頁並重新開機', async () => {
      const { user } = setup();
      const store = useProjectStore();

      await screen.findByRole('treeitem', { name: 'pnpm-lock.yaml' });
      store.createFile('src/extra.js', 'changed');
      store.setActivePath('src/extra.js');

      await user.click(screen.getByRole('button', { name: 'React' }));
      await user.click(await screen.findByRole('button', { name: 'Replace' }));

      expect(await screen.findByRole('treeitem', { name: 'App.tsx' })).toBeInTheDocument();
      expect(screen.queryByRole('treeitem', { name: 'extra.js' })).not.toBeInTheDocument();
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
      await waitFor(() => expect(WebContainer.boot).toHaveBeenCalledTimes(2));
    });

    it('瀏覽器不支援預覽時仍可切換樣板，但不嘗試開機', async () => {
      const { user } = setup({ isolated: false });

      await screen.findByRole('treeitem', { name: 'counter.js' });
      await user.click(screen.getByRole('button', { name: 'Vue' }));

      expect(await screen.findByRole('treeitem', { name: 'App.vue' })).toBeInTheDocument();
      expect(WebContainer.boot).not.toHaveBeenCalled();
    });
  });
});
