import userEvent from '@testing-library/user-event';
import { fireEvent, screen, waitFor, within } from '@testing-library/vue';
import { WebContainer } from '@webcontainer/api';
import { useProjectStore } from '@/store';
import { createPreviewBridgeMessage } from '@/test-utils/mocks/preview-bridge';
import {
  createFakeWebContainer,
  FAKE_LOCKFILE,
  FAKE_PREVIEW_URL,
  RUNNING_PROCESS,
  type FakeProcessOptions,
} from '@/test-utils/mocks/web-container';
import { FakeTerminal } from '@/test-utils/mocks/xterm';
import { renderComponent } from '@/test-utils/render';
import { createPreviewBridgeCommand, createPreviewBridgeTree, PREVIEW_COMMAND } from '@/utils/preview-bridge';
import { loadProjectDraft, saveProjectDraft } from '@/utils/project-draft';
import { resetWebContainer } from './hooks/use-web-container/boot';
import NextPage from './index.vue';

vi.mock('@webcontainer/api', () => ({ WebContainer: { boot: vi.fn() } }));
vi.mock('@xterm/xterm', async () => ({ Terminal: (await import('@/test-utils/mocks/xterm')).FakeTerminal }));
vi.mock('@xterm/addon-fit', async () => ({ FitAddon: (await import('@/test-utils/mocks/xterm')).FakeFitAddon }));
// jsdom 沒有 IndexedDB，草稿的讀寫以 mock 取代；預設沒有草稿。離開頁面的備援用 localStorage，走真正的實作
vi.mock('@/utils/project-draft', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/project-draft')>()),
  loadProjectDraft: vi.fn(() => Promise.resolve(null)),
  saveProjectDraft: vi.fn(() => Promise.resolve()),
}));

interface SetupOptions {
  /** 文件是否處於 cross-origin isolation（jsdom 預設沒有這個全域） */
  isolated?: boolean;
  processes?: Record<string, FakeProcessOptions>;
}

function setup({ isolated = true, processes }: SetupOptions = {}) {
  const fake = createFakeWebContainer({ jsh: RUNNING_PROCESS, ...processes });

  vi.stubGlobal('crossOriginIsolated', isolated);
  vi.mocked(WebContainer.boot).mockResolvedValue(fake.container as unknown as WebContainer);

  return { ...fake, ...renderComponent(NextPage), webContainer: fake.container, user: userEvent.setup() };
}

const STARTING = 'Installing dependencies and starting dev server…';
const STARTUP_INPUT = `pnpm install && ${PREVIEW_COMMAND}\r`;
/** 平台跟著專案一起掛載的隱藏檔案 */
const PLATFORM_FILES = createPreviewBridgeTree(location.origin);

type Emit = (event: string, ...args: unknown[]) => void;

/** 等開機走到啟動 dev server，再模擬它就緒 */
async function serverReady(emit: Emit) {
  await screen.findByText(STARTING);
  emit('server-ready', 5173, FAKE_PREVIEW_URL);
}

/** dev server 就緒後，lockfile 才讀回來成為專案的檔案 */
async function finishStartup(emit: Emit) {
  await serverReady(emit);

  return screen.findByRole('treeitem', { name: 'pnpm-lock.yaml' });
}

/** Monaco 自己也會放 role="alert" 的播報元素，預覽區的訊息要限定在這個區域內找 */
function getPreview() {
  return screen.getByRole('region', { name: 'Preview' });
}

/** 把分隔線拖曳指定的距離後放開；useDrag 以滑鼠位移佔視窗寬高的比例換算 */
async function dragHandle(handle: HTMLElement, movement: { movementX?: number; movementY?: number }) {
  await fireEvent.mouseDown(handle);
  await fireEvent.mouseMove(document, movement);
  await fireEvent.mouseUp(document);
}

function getPanel() {
  return screen.getByRole('region', { name: 'Panel' });
}

function getPanelHeight() {
  return Number(getPanel().style.height.replace('vh', ''));
}

/** 把面板上緣的分隔線垂直拖曳指定的距離後放開；它排在兩條欄寬分隔線之後 */
async function dragPanelHandle(movementY: number) {
  const handle = screen.getAllByTitle('drag').at(-1);

  if (!handle) throw new Error('找不到分隔線');

  await dragHandle(handle, { movementY });
}

/** dev server 就緒後取得預覽 iframe 的視窗；橋接訊息要來自它才算數 */
async function getPreviewWindow(emit: Emit) {
  await serverReady(emit);

  const frame = await screen.findByTestId<HTMLIFrameElement>('preview-frame');

  if (!frame.contentWindow) throw new Error('預覽的 iframe 沒有 contentWindow');

  return frame.contentWindow;
}

/** 模擬預覽頁的橋接腳本傳回一則訊息 */
function receiveFromPreview(source: MessageEventSource, type: string, message: string, origin = FAKE_PREVIEW_URL) {
  dispatchEvent(new MessageEvent('message', { data: createPreviewBridgeMessage(type, message), origin, source }));
}

/** 切到 Console 分頁，回傳它的內容區 */
async function openConsole(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(getPanel()).getByRole('tab', { name: 'Console' }));

  return within(getPanel()).getByRole('tabpanel', { name: 'Console' });
}

function getWidth(element: HTMLElement) {
  return Number(element.style.width.replace('vw', ''));
}

describe('Next 頁面', () => {
  afterEach(() => {
    useProjectStore().setProject({ files: [], folders: [] });
    resetWebContainer();
    FakeTerminal.reset();
    // 不用 unstubAllGlobals：它會連 vitest.setup 的 ResizeObserver 一起還原，Monaco 的自動排版需要它
    vi.stubGlobal('crossOriginIsolated', false);
    vi.clearAllMocks();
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
      ...PLATFORM_FILES,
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
      ...PLATFORM_FILES,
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

  it('連同專案一起寫入平台的隱藏 Vite 設定，但它不是專案的檔案', async () => {
    const { webContainer } = setup();

    await screen.findByText(STARTING);

    expect(webContainer.mount).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(PLATFORM_FILES));
    expect(useProjectStore().files.some(file => file.path.startsWith('.code-immediate'))).toBe(false);
    expect(screen.queryByRole('treeitem', { name: '.code-immediate' })).not.toBeInTheDocument();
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

  describe('切換樣板', () => {
    it('專案原樣未動時，選擇樣板直接取代整個專案並重新開機', async () => {
      const { webContainer, user, emit } = setup();

      await finishStartup(emit);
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
      const { webContainer, user, emit } = setup();

      await finishStartup(emit);
      useProjectStore().createFile('src/extra.js', 'changed');

      await user.click(screen.getByRole('button', { name: 'React' }));
      await user.click(await screen.findByRole('button', { name: 'Cancel' }));

      expect(screen.getByRole('treeitem', { name: 'extra.js' })).toBeInTheDocument();
      expect(WebContainer.boot).toHaveBeenCalledTimes(1);
      expect(webContainer.teardown).not.toHaveBeenCalled();
    });

    it('確認後取代整個專案、關閉所有分頁並重新開機', async () => {
      const { user, emit } = setup();
      const store = useProjectStore();

      await finishStartup(emit);
      store.createFile('src/extra.js', 'changed');
      store.setActivePath('src/extra.js');

      await user.click(screen.getByRole('button', { name: 'React' }));
      await user.click(await screen.findByRole('button', { name: 'Replace' }));

      expect(await screen.findByRole('treeitem', { name: 'App.tsx' })).toBeInTheDocument();
      expect(screen.queryByRole('treeitem', { name: 'extra.js' })).not.toBeInTheDocument();
      expect(within(screen.getByRole('tablist', { name: 'Open files' })).queryByRole('tab')).not.toBeInTheDocument();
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

  describe('終端機面板', () => {
    const VIEWPORT_HEIGHT = 1000;
    /** 面板的預設高度（vh） */
    const PANEL_HEIGHT = 30;
    const originalInnerHeight = innerHeight;

    afterEach(() => {
      vi.stubGlobal('innerHeight', originalInnerHeight);
    });

    it('預覽下方有終端機面板，專案檔案寫入後啟動 shell 並顯示它的輸出', async () => {
      const { webContainer } = setup({ processes: { jsh: { ...RUNNING_PROCESS, chunks: ['~/project ❯ '] } } });

      expect(within(getPanel()).getByRole('tab', { name: 'Terminal' })).toHaveAttribute('aria-selected', 'true');

      await waitFor(() => {
        expect(webContainer.spawn).toHaveBeenCalledWith('jsh', [], { terminal: { cols: 80, rows: 24 } });
      });
      await waitFor(() => expect(FakeTerminal.latest.written).toEqual(['~/project ❯ ']));
    });

    it('在終端機輸入的內容送進 shell', async () => {
      const { findProcess } = setup();

      await waitFor(() => expect(findProcess('jsh')).toBeDefined());

      FakeTerminal.latest.type('pnpm add dayjs\r');

      await waitFor(() => expect(findProcess('jsh')?.written).toEqual([STARTUP_INPUT, 'pnpm add dayjs\r']));
    });

    it('瀏覽器不支援預覽時不顯示面板', () => {
      setup({ isolated: false });

      expect(screen.queryByRole('region', { name: 'Panel' })).not.toBeInTheDocument();
    });

    it('拖曳面板上緣的分隔線可調整高度：往上拖變高、往下拖變矮', async () => {
      vi.stubGlobal('innerHeight', VIEWPORT_HEIGHT);
      setup();

      expect(getPanelHeight()).toBe(PANEL_HEIGHT);

      await dragPanelHandle(-100);
      expect(getPanelHeight()).toBeCloseTo(PANEL_HEIGHT + 10);

      await dragPanelHandle(50);
      expect(getPanelHeight()).toBeCloseTo(PANEL_HEIGHT + 5);
    });

    it('面板高度不會被拖到超出上下限', async () => {
      vi.stubGlobal('innerHeight', VIEWPORT_HEIGHT);
      setup();

      await dragPanelHandle(250);
      expect(getPanelHeight()).toBe(PANEL_HEIGHT);

      await dragPanelHandle(-450);
      expect(getPanelHeight()).toBe(PANEL_HEIGHT);
    });
  });

  describe('Console 面板', () => {
    it('預覽頁的 console 與未捕捉錯誤出現在 Console 分頁', async () => {
      const { emit, user } = setup();
      const preview = await getPreviewWindow(emit);

      receiveFromPreview(preview, 'log', 'hello from preview');
      receiveFromPreview(preview, 'error', 'Uncaught Error: boom');

      const panel = await openConsole(user);

      expect(await within(panel).findByText('hello from preview')).toHaveClass('console-message', 'log');
      expect(within(panel).getByText('Uncaught Error: boom')).toHaveClass('console-message', 'error');
    });

    it('不是預覽 iframe 送來的訊息不顯示', async () => {
      const { emit, user } = setup();
      const preview = await getPreviewWindow(emit);

      receiveFromPreview(parent, 'log', 'from the host page');
      receiveFromPreview(preview, 'log', 'from another origin', 'https://evil.test');
      receiveFromPreview(preview, 'log', 'from preview');

      const panel = await openConsole(user);

      expect(await within(panel).findByText('from preview')).toBeInTheDocument();
      expect(within(panel).queryByText('from the host page')).not.toBeInTheDocument();
      expect(within(panel).queryByText('from another origin')).not.toBeInTheDocument();
    });

    it('輸入的指令送進預覽頁執行', async () => {
      const { emit, user } = setup();
      const preview = await getPreviewWindow(emit);
      const postMessage = vi.spyOn(preview, 'postMessage').mockImplementation(() => {});
      const panel = await openConsole(user);

      await user.type(within(panel).getByRole('textbox', { name: 'Console command' }), 'document.title{enter}');

      expect(postMessage).toHaveBeenCalledExactlyOnceWith(
        createPreviewBridgeCommand('document.title'),
        FAKE_PREVIEW_URL,
      );
    });

    it('Clear 清空訊息', async () => {
      const { emit, user } = setup();
      const preview = await getPreviewWindow(emit);

      receiveFromPreview(preview, 'log', 'hello from preview');

      const panel = await openConsole(user);

      await within(panel).findByText('hello from preview');
      await user.click(within(panel).getByRole('button', { name: 'Clear' }));

      expect(within(panel).queryByText('hello from preview')).not.toBeInTheDocument();
    });

    it('換成另一份樣板時清空訊息', async () => {
      const { emit, user } = setup();
      const preview = await getPreviewWindow(emit);

      receiveFromPreview(preview, 'log', 'hello from preview');

      const panel = await openConsole(user);

      await within(panel).findByText('hello from preview');
      await user.click(screen.getByRole('button', { name: 'Vue' }));

      await waitFor(() => expect(within(panel).queryByText('hello from preview')).not.toBeInTheDocument());
    });
  });

  describe('欄寬拖曳', () => {
    const VIEWPORT_WIDTH = 1000;
    /** 檔案樹與編輯器的預設寬度（vw） */
    const TREE_WIDTH = 18;
    const EDITOR_WIDTH = 41;
    const originalInnerWidth = innerWidth;

    function setupColumns() {
      vi.stubGlobal('innerWidth', VIEWPORT_WIDTH);

      const context = setup();
      const [treeHandle, previewHandle] = screen.getAllByTitle('drag');

      if (!treeHandle || !previewHandle) throw new Error('找不到分隔線');

      return {
        ...context,
        treeHandle,
        previewHandle,
        tree: screen.getByRole('navigation', { name: 'Files' }),
        editor: screen.getByRole('region', { name: 'Editor' }),
      };
    }

    afterEach(() => {
      vi.stubGlobal('innerWidth', originalInnerWidth);
      vi.restoreAllMocks();
    });

    it('檔案樹與編輯器各有預設寬度，預覽佔剩下的空間', () => {
      const { tree, editor } = setupColumns();

      expect(getWidth(tree)).toBe(TREE_WIDTH);
      expect(getWidth(editor)).toBe(EDITOR_WIDTH);
      expect(getPreview().style.width).toBe('');
    });

    it('拖曳檔案樹右側的分隔線，檔案樹變寬、編輯器等量變窄', async () => {
      const { tree, editor, treeHandle } = setupColumns();

      await dragHandle(treeHandle, { movementX: 50 });

      expect(getWidth(tree)).toBeCloseTo(TREE_WIDTH + 5);
      expect(getWidth(editor)).toBeCloseTo(EDITOR_WIDTH - 5);
    });

    it('拖曳預覽左側的分隔線，只改變編輯器的寬度', async () => {
      const { tree, editor, previewHandle } = setupColumns();

      await dragHandle(previewHandle, { movementX: -100 });

      expect(getWidth(editor)).toBeCloseTo(EDITOR_WIDTH - 10);
      expect(getWidth(tree)).toBe(TREE_WIDTH);
    });

    it('任何一欄都不會被拖到小於下限', async () => {
      const { tree, editor, treeHandle, previewHandle } = setupColumns();

      await dragHandle(treeHandle, { movementX: -90 });
      expect(getWidth(tree)).toBe(TREE_WIDTH);

      await dragHandle(previewHandle, { movementX: 320 });

      // 編輯器再寬下去，預覽就會小於下限
      expect(getWidth(editor)).toBe(EDITOR_WIDTH);
    });

    it('檔案樹拖寬到 40vw 以上後，預覽左側的分隔線仍能左右拖曳', async () => {
      const { tree, editor, treeHandle, previewHandle } = setupColumns();

      await dragHandle(treeHandle, { movementX: 250 });

      expect(getWidth(tree)).toBeCloseTo(TREE_WIDTH + 25);
      expect(getWidth(editor)).toBeCloseTo(EDITOR_WIDTH - 25);

      await dragHandle(previewHandle, { movementX: 50 });

      expect(getWidth(editor)).toBeCloseTo(EDITOR_WIDTH - 20);

      await dragHandle(previewHandle, { movementX: -30 });

      expect(getWidth(editor)).toBeCloseTo(EDITOR_WIDTH - 23);
    });

    it('拖曳期間預覽的 iframe 不攔截滑鼠事件，放開後恢復', async () => {
      const { emit, treeHandle } = setupColumns();

      await serverReady(emit);

      const frame = await screen.findByTitle('Preview');

      await fireEvent.mouseDown(treeHandle);
      expect(frame).toHaveClass('pointer-events-none');

      await fireEvent.mouseUp(document);
      expect(frame).not.toHaveClass('pointer-events-none');
    });
  });
});
