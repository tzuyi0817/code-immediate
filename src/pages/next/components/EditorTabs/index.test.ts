import userEvent from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { useProjectStore } from '@/store';
import { renderComponent } from '@/test-utils/render';
import EditorTabs from './index.vue';

function setup(openPaths: string[] = ['src/main.ts', 'index.html']) {
  const store = useProjectStore();

  store.setProject({ files: [], folders: [] });
  store.setProject({
    files: [
      { path: 'index.html', content: '' },
      { path: 'src/main.ts', content: '' },
      { path: 'src/index.ts', content: '' },
      { path: 'src/utils/index.ts', content: '' },
    ],
    folders: [],
  });
  openPaths.forEach(path => store.setActivePath(path));

  return { store, user: userEvent.setup(), ...renderComponent(EditorTabs) };
}

describe('EditorTabs', () => {
  it('依開啟順序為每個開啟的檔案顯示一個分頁，並標示作用中的分頁', () => {
    setup();

    const tabs = screen.getAllByRole('tab');

    expect(tabs.map(tab => tab.textContent?.trim())).toEqual(['main.ts', 'index.html']);
    expect(screen.getByRole('tab', { name: 'main.ts' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'index.html' })).toHaveAttribute('aria-selected', 'true');
  });

  it('沒有開啟的檔案時不顯示可選的分頁', () => {
    setup([]);

    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('切換到被點擊的分頁', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('tab', { name: 'main.ts' }));

    expect(store.activePath).toBe('src/main.ts');
    expect(screen.getByRole('tab', { name: 'main.ts' })).toHaveAttribute('aria-selected', 'true');
  });

  it('以分頁上的關閉按鈕關閉分頁', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Close index.html' }));

    expect(store.openPaths).toEqual(['src/main.ts']);
    expect(store.activePath).toBe('src/main.ts');
    expect(screen.queryByRole('tab', { name: 'index.html' })).not.toBeInTheDocument();
  });

  it('檔名相同的分頁會加上資料夾名稱', () => {
    setup(['src/index.ts', 'src/utils/index.ts', 'src/main.ts']);

    expect(screen.getByRole('tab', { name: 'index.ts src' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'index.ts src/utils' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'main.ts' })).toBeInTheDocument();
  });

  describe('分頁超出寬度時', () => {
    beforeEach(() => {
      vi.mocked(Element.prototype.scrollIntoView).mockClear();
    });

    it('一開始就把作用中的分頁捲進可視範圍', () => {
      setup();

      const [target] = vi.mocked(Element.prototype.scrollIntoView).mock.contexts;

      expect(target).toContainElement(screen.getByRole('tab', { name: 'index.html' }));
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', inline: 'nearest' });
    });

    it('切換作用中的檔案時，把它的分頁捲進可視範圍', async () => {
      const { store } = setup();

      vi.mocked(Element.prototype.scrollIntoView).mockClear();
      store.setActivePath('src/utils/index.ts');

      const tab = await screen.findByRole('tab', { name: 'index.ts', selected: true });
      const [target] = vi.mocked(Element.prototype.scrollIntoView).mock.contexts;

      expect(target).toContainElement(tab);
    });

    it('沒有作用中的檔案時不捲動', () => {
      setup([]);

      expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    });

    it('垂直滾輪會水平捲動分頁列', async () => {
      setup();

      const tablist = screen.getByRole('tablist', { name: 'Open files' });

      await fireEvent.wheel(tablist, { deltaY: 120 });
      expect(tablist.scrollLeft).toBe(120);

      await fireEvent.wheel(tablist, { deltaY: -50 });
      expect(tablist.scrollLeft).toBe(70);
    });

    it('水平滾動（觸控板）交給瀏覽器處理，不重複捲動', async () => {
      setup();

      const tablist = screen.getByRole('tablist', { name: 'Open files' });

      await fireEvent.wheel(tablist, { deltaX: 80, deltaY: 10 });

      expect(tablist.scrollLeft).toBe(0);
    });
  });
});
