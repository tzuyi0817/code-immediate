import { screen, waitFor, within } from '@testing-library/vue';
import { WebContainer } from '@webcontainer/api';
import { useProjectStore } from '@/store';
import { FAKE_LOCKFILE, FAKE_PREVIEW_URL } from '@/test-utils/mocks/web-container';
import {
  finishStartup,
  getPreview,
  resetNextPage,
  serverReady,
  setupNextPage as setup,
  STARTING,
  STARTUP_INPUT,
} from '@/test-utils/next-page';
import { createPreviewBridgeScript } from '@/utils/preview-bridge';
import { loadProjectDraft, saveProjectDraft } from '@/utils/project-draft';

vi.mock('@webcontainer/api', () => ({ WebContainer: { boot: vi.fn() } }));
vi.mock('@xterm/xterm', async () => ({ Terminal: (await import('@/test-utils/mocks/xterm')).FakeTerminal }));
vi.mock('@xterm/addon-fit', async () => ({ FitAddon: (await import('@/test-utils/mocks/xterm')).FakeFitAddon }));
// jsdom 沒有 IndexedDB，草稿的讀寫以 mock 取代；預設沒有草稿。離開頁面的備援用 localStorage，走真正的實作
vi.mock('@/utils/project-draft', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/project-draft')>()),
  loadProjectDraft: vi.fn(() => Promise.resolve(null)),
  saveProjectDraft: vi.fn(() => Promise.resolve()),
}));

describe('Next 頁面', () => {
  afterEach(() => {
    resetNextPage();
  });

  it('進入頁面後自動開機，dev server 啟動前顯示目前進度', async () => {
    setup();

    expect(await screen.findByText(STARTING)).toBeInTheDocument();
    expect(screen.queryByTitle('Preview')).not.toBeInTheDocument();
  });

  it('專案為空時載入預設的 ES6 樣板，並把它寫入 WebContainer', async () => {
    const { webContainer } = setup();

    await screen.findByText(STARTING);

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

    await screen.findByText(STARTING);

    expect(webContainer.mount).toHaveBeenCalledExactlyOnceWith({
      'package.json': { file: { contents: '{}' } },
      src: { directory: {} },
    });
  });

  it('有草稿時還原草稿，不載入預設樣板，並以草稿內容開機', async () => {
    vi.mocked(loadProjectDraft).mockResolvedValueOnce({
      id: 'draft-1',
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

    await screen.findByText(STARTING);

    expect(webContainer.mount).toHaveBeenCalledExactlyOnceWith({
      'package.json': { file: { contents: '{}' } },
      'draft.js': { file: { contents: 'draft' } },
    });
  });

  it('草稿還原完成前不能新增檔案或資料夾，完成後才可以', async () => {
    const draft = Promise.withResolvers<null>();

    vi.mocked(loadProjectDraft).mockReturnValueOnce(draft.promise);
    setup();

    const files = screen.getByRole('navigation', { name: 'Files' });

    expect(within(files).getByRole('button', { name: 'New file' })).toBeDisabled();
    expect(within(files).getByRole('button', { name: 'New folder' })).toBeDisabled();

    draft.resolve(null);

    await waitFor(() => {
      expect(within(files).getByRole('button', { name: 'New file' })).toBeEnabled();
    });
    expect(within(files).getByRole('button', { name: 'New folder' })).toBeEnabled();
  });

  it('dev server 就緒後 lockfile 成為專案的檔案並存進草稿，但不寫回 WebContainer', async () => {
    const { webContainer, emit } = setup();

    expect(await finishStartup(emit)).toBeInTheDocument();

    await waitFor(() => {
      expect(saveProjectDraft).toHaveBeenLastCalledWith(
        expect.objectContaining({
          files: expect.arrayContaining([{ path: 'pnpm-lock.yaml', content: FAKE_LOCKFILE }]),
        }),
        expect.any(String),
      );
    });
    expect(webContainer.fs.writeFile).not.toHaveBeenCalled();
  });

  it('開機後在檔案樹新增的檔案會寫入 WebContainer', async () => {
    const { webContainer, user } = setup();

    await screen.findByText(STARTING);
    await user.click(screen.getByRole('button', { name: 'New file in src' }));
    await user.type(await screen.findByRole('textbox', { name: 'New file name' }), 'components/Foo.vue{Enter}');

    await waitFor(() => expect(webContainer.fs.mkdir).toHaveBeenCalledWith('src/components', { recursive: true }));
    await waitFor(() => expect(webContainer.fs.writeFile).toHaveBeenCalledWith('src/components/Foo.vue', ''));
  });

  it('Console 的橋接腳本交給 WebContainer 注入預覽頁，掛載的只有專案的檔案', async () => {
    useProjectStore().setProject({ files: [{ path: 'package.json', content: '{}' }], folders: [] });

    const { webContainer } = setup();

    await screen.findByText(STARTING);

    expect(webContainer.setPreviewScript).toHaveBeenCalledExactlyOnceWith(createPreviewBridgeScript(location.origin));
    expect(webContainer.mount).toHaveBeenCalledExactlyOnceWith({ 'package.json': { file: { contents: '{}' } } });
  });

  it('預覽由平台指令啟動：使用者在終端機另外開的 server 不會換掉預覽', async () => {
    const { emit } = setup();

    await serverReady(emit);
    emit('server-ready', 5174, 'https://abc--5174--local.webcontainer.io');

    expect(screen.getByTitle('Preview')).toHaveAttribute('src', FAKE_PREVIEW_URL);
  });

  it('專案檔案寫入後，把安裝並啟動 dev server 的指令打進終端機的 shell，不另外啟動行程', async () => {
    const { webContainer, findProcess } = setup();

    await waitFor(() => expect(findProcess('jsh')?.written).toEqual([STARTUP_INPUT]));

    expect(webContainer.spawn).toHaveBeenCalledExactlyOnceWith('jsh', [], expect.anything());
    expect(within(getPreview()).getByRole('status')).toHaveTextContent('Follow the progress in the terminal below.');
  });

  it('dev server 被停掉時收起預覽並提示從終端機重新啟動；重新啟動後預覽回來', async () => {
    const { emit } = setup();

    await serverReady(emit);
    await screen.findByTitle('Preview');

    emit('port', 5173, 'close', FAKE_PREVIEW_URL);

    expect(await within(getPreview()).findByRole('status')).toHaveTextContent('Dev server stopped');
    expect(screen.queryByTitle('Preview')).not.toBeInTheDocument();

    emit('server-ready', 5173, FAKE_PREVIEW_URL);

    expect(await screen.findByTitle('Preview')).toHaveAttribute('src', FAKE_PREVIEW_URL);
  });

  it('dev server 就緒後，以 iframe 顯示預覽網址', async () => {
    const { emit } = setup();

    await serverReady(emit);

    expect(await screen.findByTitle('Preview')).toHaveAttribute('src', FAKE_PREVIEW_URL);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('檔案寫不進 WebContainer 時在預覽上方提示，預覽保留，寫入成功後提示消失', async () => {
    const { webContainer, emit } = setup();
    const store = useProjectStore();

    await serverReady(emit);
    await screen.findByTitle('Preview');
    webContainer.fs.writeFile.mockRejectedValueOnce(new Error('disk full'));
    store.updateFileContent('index.html', 'first');

    const alert = await within(getPreview()).findByRole('alert');

    expect(alert).toHaveTextContent('Some file changes are not syncing');
    expect(alert).toHaveTextContent('disk full');
    expect(screen.getByTitle('Preview')).toBeInTheDocument();

    store.updateFileContent('index.html', 'second');

    await waitFor(() => expect(within(getPreview()).queryByRole('alert')).not.toBeInTheDocument());
  });

  it('瀏覽器不支援時顯示提示，且不嘗試開機', () => {
    setup({ isolated: false });

    expect(within(getPreview()).getByRole('alert')).toHaveTextContent('This browser cannot run the preview');
    expect(WebContainer.boot).not.toHaveBeenCalled();
    expect(screen.queryByTitle('Preview')).not.toBeInTheDocument();
  });

  it('失敗時顯示錯誤訊息，按下 Retry 後重新開機', async () => {
    const { user, emit } = setup();

    await screen.findByText(STARTING);
    emit('error', { message: 'worker crashed' });

    expect(await within(getPreview()).findByRole('alert')).toHaveTextContent('worker crashed');

    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(WebContainer.boot).toHaveBeenCalledTimes(2);
  });

  it('在終端機安裝套件後，package.json 與 lockfile 的變更出現在檔案樹、編輯器與草稿', async () => {
    const { webContainer, emitFileChange } = setup();
    const store = useProjectStore();

    await waitFor(() => expect(webContainer.fs.watch).toHaveBeenCalledTimes(1));
    await screen.findByRole('treeitem', { name: 'package.json' });
    store.setActivePath('package.json');

    // 模擬 `pnpm add dayjs` 跑完：package.json 多了依賴、lockfile 被寫出來，node_modules 也多了東西
    const packageJson = '{"dependencies":{"dayjs":"^1.11.0"}}';
    const projectFiles = Object.fromEntries(store.files.map(file => [file.path, file.content]));

    webContainer.fs.setContents({
      ...projectFiles,
      'package.json': packageJson,
      'pnpm-lock.yaml': 'lockfileVersion: 9\n',
      'node_modules/dayjs/index.js': 'module.exports = {}',
    });
    emitFileChange('node_modules/dayjs/index.js');
    emitFileChange('package.json');
    emitFileChange('pnpm-lock.yaml');

    expect(await screen.findByRole('treeitem', { name: 'pnpm-lock.yaml' })).toBeInTheDocument();
    expect(screen.queryByRole('treeitem', { name: 'node_modules' })).not.toBeInTheDocument();
    expect(store.files).toContainEqual({ path: 'package.json', content: packageJson });
    expect(store.activePath).toBe('package.json');

    await waitFor(() => {
      expect(saveProjectDraft).toHaveBeenLastCalledWith(
        expect.objectContaining({ files: expect.arrayContaining([{ path: 'package.json', content: packageJson }]) }),
        expect.any(String),
      );
    });
    expect(webContainer.fs.writeFile).not.toHaveBeenCalled();
  });
});
