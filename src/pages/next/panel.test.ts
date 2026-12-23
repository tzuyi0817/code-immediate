import { screen, waitFor, within } from '@testing-library/vue';
import { reloadPreview } from '@webcontainer/api/utils';
import { useProjectStore } from '@/store';
import { FAKE_PREVIEW_URL, RUNNING_PROCESS } from '@/test-utils/mocks/web-container';
import { FakeTerminal } from '@/test-utils/mocks/xterm';
import {
  dragPanelHandle,
  getPanel,
  getPanelHeight,
  getPreviewWindow,
  openConsole,
  receiveFromPreview,
  resetNextPage,
  setupNextPage as setup,
  STARTUP_INPUT,
} from '@/test-utils/next-page';
import { createPreviewBridgeCommand } from '@/utils/preview-bridge';
import { MIN_PANEL_HEIGHT } from './hooks/use-panel-height';
import { RELOAD_DELAY } from './hooks/use-preview-recovery';
import { SYNC_DELAY } from './hooks/use-project-sync';

vi.mock('@webcontainer/api', () => ({ WebContainer: { boot: vi.fn() } }));
vi.mock('@webcontainer/api/utils', () => ({ reloadPreview: vi.fn(() => Promise.resolve()) }));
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
    vi.useRealTimers();
    resetNextPage();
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

    it.each([600, 240])('%dpx 高的視窗把面板拖到最低後，往上拖立刻跟著變高', async height => {
      vi.stubGlobal('innerHeight', height);
      setup();

      for (let step = 0; step < 12; step++) await dragPanelHandle(10);

      const lowest = getPanelHeight();

      expect((lowest / 100) * height).toBeCloseTo(MIN_PANEL_HEIGHT);

      await dragPanelHandle(-20);

      expect(getPanelHeight()).toBeCloseTo(lowest + (20 / height) * 100);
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

    it('預覽頁回報出過錯後，編輯檔案會重新載入預覽', async () => {
      const { emit } = setup();
      const preview = await getPreviewWindow(emit);
      const store = useProjectStore();

      vi.useFakeTimers();
      receiveFromPreview(preview, 'crash', '');
      store.updateFileContent(store.files[0]?.path ?? '', 'fixed');
      await vi.advanceTimersByTimeAsync(SYNC_DELAY + RELOAD_DELAY - 1);

      expect(reloadPreview).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);

      expect(reloadPreview).toHaveBeenCalledExactlyOnceWith(screen.getByTestId('preview-frame'));
    });

    it('出過錯的預覽頁換成新的頁面後，寫入檔案不再重新載入它', async () => {
      const { emit, webContainer } = setup();
      const preview = await getPreviewWindow(emit);
      const store = useProjectStore();
      const path = store.files[0]?.path ?? '';

      vi.useFakeTimers();
      receiveFromPreview(preview, 'crash', '');
      receiveFromPreview(preview, 'load', '');
      await vi.advanceTimersByTimeAsync(RELOAD_DELAY);
      store.updateFileContent(path, 'fixed');
      await vi.advanceTimersByTimeAsync(SYNC_DELAY);

      expect(webContainer.fs.writeFile).toHaveBeenCalledWith(path, 'fixed');

      await vi.advanceTimersByTimeAsync(RELOAD_DELAY);

      expect(reloadPreview).not.toHaveBeenCalled();
    });

    it('預覽頁回報熱更新接不上時重新載入它', async () => {
      const { emit } = setup();
      const preview = await getPreviewWindow(emit);

      receiveFromPreview(preview, 'stale', '');

      expect(reloadPreview).toHaveBeenCalledOnce();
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

    it('預覽還沒出現時不能輸入指令，並說明原因；預覽出現後就可以', async () => {
      const { emit, user } = setup();
      const panel = await openConsole(user);
      const commandLine = within(panel).getByRole('textbox', { name: 'Console command' });

      expect(commandLine).toHaveAttribute('readonly');
      expect(within(panel).getByText('Preview is not running')).toBeVisible();

      await getPreviewWindow(emit);

      expect(commandLine).not.toHaveAttribute('readonly');
      expect(within(panel).queryByText('Preview is not running')).not.toBeInTheDocument();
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
});
