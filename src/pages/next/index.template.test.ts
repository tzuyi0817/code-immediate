import { screen, waitFor, within } from '@testing-library/vue';
import { WebContainer } from '@webcontainer/api';
import { useProjectStore } from '@/store';
import { finishStartup, resetNextPage, setupNextPage as setup } from '@/test-utils/next-page';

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
});
