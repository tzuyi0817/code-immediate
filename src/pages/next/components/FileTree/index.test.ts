import userEvent from '@testing-library/user-event';
import { fireEvent, screen, waitFor, within } from '@testing-library/vue';
import { useProjectStore } from '@/store';
import { renderComponent } from '@/test-utils/render';
import FileTree from './index.vue';

function setup() {
  const store = useProjectStore();

  store.setProject({
    files: [
      { path: 'index.html', content: '' },
      { path: 'src/main.ts', content: '' },
      { path: 'src/components/Foo.vue', content: '' },
    ],
    folders: ['public'],
  });
  store.setActivePath(null);

  return { store, user: userEvent.setup(), ...renderComponent(FileTree) };
}

function itemNames() {
  return screen.getAllByRole('treeitem').map(item => item.getAttribute('aria-label'));
}

describe('FileTree', () => {
  it('資料夾排在檔案之前，並巢狀顯示在上層資料夾之下', () => {
    setup();

    expect(itemNames()).toEqual(['public', 'src', 'components', 'Foo.vue', 'main.ts', 'index.html']);
    expect(
      within(screen.getByRole('treeitem', { name: 'components' })).getByRole('treeitem', { name: 'Foo.vue' }),
    ).toBeInTheDocument();
  });

  it('把被點擊的檔案標示為已選取', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'main.ts' }));

    expect(store.activePath).toBe('src/main.ts');
    expect(screen.getByRole('treeitem', { name: 'main.ts' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('treeitem', { name: 'index.html' })).toHaveAttribute('aria-selected', 'false');
  });

  it('收合與展開資料夾', async () => {
    const { user } = setup();
    const src = screen.getByRole('treeitem', { name: 'src' });

    expect(src).toHaveAttribute('aria-expanded', 'true');

    await user.click(screen.getByRole('button', { name: 'src' }));

    expect(src).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('treeitem', { name: 'main.ts' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'src' }));

    expect(screen.getByRole('treeitem', { name: 'main.ts' })).toBeInTheDocument();
  });

  it('在根目錄新增檔案，一併建立缺少的資料夾並開啟該檔案', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'New file' }));
    await user.type(await screen.findByRole('textbox', { name: 'New file name' }), 'src/utils/sum.ts{Enter}');

    expect(store.files.at(-1)).toEqual({ path: 'src/utils/sum.ts', content: '' });
    expect(store.activePath).toBe('src/utils/sum.ts');
    expect(screen.getByRole('treeitem', { name: 'sum.ts' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
  });

  it('在資料夾內新增檔案時，先展開該資料夾', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'components' }));
    await user.click(screen.getByRole('button', { name: 'New file in components' }));
    await user.type(screen.getByRole('textbox', { name: 'New file name' }), 'Bar.vue{Enter}');

    expect(store.files.at(-1)?.path).toBe('src/components/Bar.vue');
    expect(screen.getByRole('treeitem', { name: 'Bar.vue' })).toBeInTheDocument();
  });

  it('新增空資料夾', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'New folder in src' }));
    await user.type(screen.getByRole('textbox', { name: 'New folder name' }), 'assets{Enter}');

    expect(store.folders).toContain('src/assets');
    expect(screen.getByRole('treeitem', { name: 'assets' })).toBeInTheDocument();
  });

  it('名稱不被接受時顯示原因，輸入框維持開啟', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'New file' }));
    await user.type(await screen.findByRole('textbox', { name: 'New file name' }), 'index.html{Enter}');

    expect(screen.getByRole('alert')).toHaveTextContent('already exists');
    expect(screen.getByRole('textbox', { name: 'New file name' })).toBeInTheDocument();
    expect(store.files).toHaveLength(3);
  });

  it.each([
    ['根目錄', 'New file'],
    ['資料夾', 'New file in src'],
  ])('%s的新增輸入框開著時再按一次同一顆新增按鈕，輸入框仍可直接輸入', async (_label, button) => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: button }));
    await user.type(await screen.findByRole('textbox', { name: 'New file name' }), 'draft');
    await user.click(screen.getByRole('button', { name: button }));

    const input = await screen.findByRole('textbox', { name: 'New file name' });

    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue('');

    await user.keyboard('again.ts{Enter}');

    expect(store.files.at(-1)?.path).toMatch(/again\.ts$/);
  });

  // user-event 不支援輸入法組字，以 fireEvent 派送組字中的按鍵；Safari 在組字結束後才送 keyCode 229 的 keydown
  it.each([
    ['輸入法組字中', { isComposing: true }],
    ['Safari 輸入法剛結束組字', { keyCode: 229 }],
  ])('%s時按 Enter 或 Escape 只是在選字，不送出也不關閉輸入框', async (_label, init) => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'New file in src' }));

    const input = screen.getByRole('textbox', { name: 'New file name' });

    await user.type(input, 'yuan');
    await fireEvent.keyDown(input, { key: 'Enter', ...init });
    await fireEvent.keyDown(input, { key: 'Escape', ...init });

    expect(store.files).toHaveLength(3);
    expect(screen.getByRole('textbox', { name: 'New file name' })).toHaveValue('yuan');
  });

  it('按 Escape 立即關閉輸入框', async () => {
    const { user } = setup();

    await user.click(screen.getByRole('button', { name: 'New file in src' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('按 Escape 取消，專案不變', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'New folder' }));
    await user.type(await screen.findByRole('textbox', { name: 'New folder name' }), 'docs{Escape}');

    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
    expect(store.folders).toEqual(['public']);
  });

  it('檔案改名時，以目前的名稱為起點', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Rename main.ts' }));

    const input = screen.getByRole('textbox', { name: 'Rename main.ts' });

    expect(input).toHaveValue('main.ts');

    await user.clear(input);
    await user.type(input, 'entry.ts{Enter}');

    expect(store.files.map(file => file.path)).toContain('src/entry.ts');
    expect(screen.getByRole('treeitem', { name: 'entry.ts' })).toBeInTheDocument();
  });

  it('資料夾改名時，連同裡面的檔案一起改', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Rename src' }));
    await user.clear(screen.getByRole('textbox', { name: 'Rename src' }));
    await user.type(screen.getByRole('textbox', { name: 'Rename src' }), 'app{Enter}');

    expect(store.files.map(file => file.path)).toEqual(['index.html', 'app/main.ts', 'app/components/Foo.vue']);
  });

  it('確認後才刪除', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Delete src' }));

    expect(store.files).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('button', { name: 'Confirm delete src' })).not.toBeInTheDocument();
    expect(store.files).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Delete src' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete src' }));

    expect(store.files.map(file => file.path)).toEqual(['index.html']);
    expect(screen.queryByRole('treeitem', { name: 'src' })).not.toBeInTheDocument();
  });

  it('刪除確認中點選別列時，取消這一列的刪除確認', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Delete index.html' }));

    expect(screen.getByRole('button', { name: 'Confirm delete index.html' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'main.ts' }));

    expect(screen.queryByRole('button', { name: 'Confirm delete index.html' })).not.toBeInTheDocument();
    expect(store.files).toHaveLength(3);
  });

  it('先選取一列、再按另一列的刪除，點回原本選取的列時取消刪除確認', async () => {
    const { user } = setup();

    await user.click(screen.getByRole('button', { name: 'main.ts' }));
    await user.click(screen.getByRole('button', { name: 'Delete index.html' }));
    await user.click(screen.getByRole('button', { name: 'main.ts' }));

    expect(screen.queryByRole('button', { name: 'Confirm delete index.html' })).not.toBeInTheDocument();
  });

  it('同時只有一列在刪除確認', async () => {
    const { user } = setup();

    await user.click(screen.getByRole('button', { name: 'Delete index.html' }));
    await user.click(screen.getByRole('button', { name: 'Delete main.ts' }));

    expect(screen.getAllByRole('button', { name: /^Confirm delete / })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Confirm delete main.ts' })).toBeInTheDocument();
  });

  it('刪除確認中點選同一列，確認列維持開啟', async () => {
    const { user } = setup();

    await user.click(screen.getByRole('button', { name: 'Delete index.html' }));
    await user.click(screen.getByRole('button', { name: 'index.html' }));

    expect(screen.getByRole('button', { name: 'Confirm delete index.html' })).toBeInTheDocument();
  });

  it('用鍵盤按刪除後，焦點移到確認列的 Cancel', async () => {
    const { user } = setup();

    screen.getByRole('button', { name: 'Delete index.html' }).focus();
    await user.keyboard('{Enter}');

    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('取消刪除後，焦點回到這一列', async () => {
    const { user } = setup();

    screen.getByRole('button', { name: 'Delete index.html' }).focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('button', { name: 'Confirm delete index.html' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'index.html' })).toHaveFocus();
  });

  it('在刪除按鈕上按住 Enter，重複的按鍵不會接著觸發 Cancel 與這一列', async () => {
    const { store, user } = setup();

    screen.getByRole('button', { name: 'Delete index.html' }).focus();
    await user.keyboard('{Enter>4}');

    expect(screen.getByRole('button', { name: 'Confirm delete index.html' })).toBeInTheDocument();
    expect(store.activePath).toBeNull();
  });

  it('在資料夾的刪除按鈕上按住 Enter，重複的按鍵不會接著觸發 Cancel，資料夾也不會被收合', async () => {
    const { user } = setup();

    screen.getByRole('button', { name: 'Delete src' }).focus();
    await user.keyboard('{Enter>3}');

    expect(screen.getByRole('button', { name: 'Confirm delete src' })).toBeInTheDocument();
    expect(screen.getByRole('treeitem', { name: 'src' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('在改名按鈕上按住 Enter，輸入框不會被重複的按鍵以原名送出', async () => {
    const { user } = setup();

    screen.getByRole('button', { name: 'Rename index.html' }).focus();
    await user.keyboard('{Enter>4}');

    expect(screen.getByRole('textbox', { name: 'Rename index.html' })).toHaveValue('index.html');
  });

  it('在新增檔案按鈕上按住 Enter，輸入框不會被重複的按鍵以空名送出', async () => {
    const { store, user } = setup();
    const filesBefore = store.files;

    screen.getByRole('button', { name: 'New file in src' }).focus();
    await user.keyboard('{Enter>4}');

    expect(screen.getByRole('textbox', { name: 'New file name' })).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(store.files).toBe(filesBefore);
  });

  it('刪除確認中點選別列，焦點留在點選的那一列', async () => {
    const { user } = setup();

    await user.click(screen.getByRole('button', { name: 'Delete index.html' }));
    await user.click(screen.getByRole('button', { name: 'main.ts' }));

    expect(screen.getByRole('button', { name: 'main.ts' })).toHaveFocus();
  });

  it('焦點在確認列上時仍顯示紅底，不被聚焦底色蓋掉', async () => {
    const { user } = setup();

    screen.getByRole('button', { name: 'Delete index.html' }).focus();
    await user.keyboard('{Enter}');

    // eslint-disable-next-line testing-library/no-node-access -- 底色在列的容器上，沒有可查詢的角色
    const row = screen.getByRole('button', { name: 'Confirm delete index.html' }).parentElement?.parentElement;

    expect(row).toHaveClass('bg-red-500/14');
    expect(row).not.toHaveClass('focus-within:bg-white/6');
  });

  it('觸控時只有最後點選的那一列顯示動作按鈕，其餘列收起不佔位', async () => {
    const { user } = setup();
    const actionsOf = (name: string) => screen.getByRole('group', { name: `Actions for ${name}` });

    expect(actionsOf('src')).toHaveClass('pointer-coarse:hidden');

    await user.click(screen.getByRole('button', { name: 'src' }));

    expect(actionsOf('src')).toHaveClass('pointer-coarse:opacity-100');
    expect(actionsOf('src')).not.toHaveClass('pointer-coarse:hidden');
    expect(actionsOf('public')).toHaveClass('pointer-coarse:hidden');

    await user.click(screen.getByRole('button', { name: 'index.html' }));

    expect(actionsOf('index.html')).toHaveClass('pointer-coarse:opacity-100');
    expect(actionsOf('src')).toHaveClass('pointer-coarse:hidden');
  });

  it('改名後選取跟著新路徑，觸控時按鈕仍顯示', async () => {
    const { user } = setup();
    const actionsOf = (name: string) => screen.getByRole('group', { name: `Actions for ${name}` });

    await user.click(screen.getByRole('button', { name: 'Foo.vue' }));
    await user.click(screen.getByRole('button', { name: 'Rename src' }));

    const input = screen.getByRole('textbox', { name: 'Rename src' });

    await user.clear(input);
    await user.type(input, 'app{Enter}');

    expect(actionsOf('Foo.vue')).toHaveClass('pointer-coarse:opacity-100');

    await user.click(screen.getByRole('button', { name: 'Rename Foo.vue' }));
    await user.clear(screen.getByRole('textbox', { name: 'Rename Foo.vue' }));
    await user.type(screen.getByRole('textbox', { name: 'Rename Foo.vue' }), 'Bar.vue{Enter}');

    expect(actionsOf('Bar.vue')).toHaveClass('pointer-coarse:opacity-100');
  });

  it('沒有任何檔案時提示建立檔案', () => {
    useProjectStore().setProject({ files: [], folders: [] });
    renderComponent(FileTree);

    expect(screen.getByText('No files yet. Create one to get started.')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading files' })).not.toBeInTheDocument();
  });

  it('停用期間（草稿還原完成前）顯示載入中，不提示建立檔案', () => {
    useProjectStore().setProject({ files: [], folders: [] });
    renderComponent(FileTree, { props: { disabled: true } });

    expect(screen.getByRole('status', { name: 'Loading files' })).toBeInTheDocument();
    expect(screen.queryByText('No files yet. Create one to get started.')).not.toBeInTheDocument();
  });
});
