import { fireEvent, screen } from '@testing-library/vue';
import {
  dragHandle,
  getPreview,
  getWidth,
  resetNextPage,
  serverReady,
  setupNextPage as setup,
} from '@/test-utils/next-page';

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
