import userEvent from '@testing-library/user-event';
import { screen, waitFor, within } from '@testing-library/vue';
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
  it('lists folders before files, nested under their parents', () => {
    setup();

    expect(itemNames()).toEqual(['public', 'src', 'components', 'Foo.vue', 'main.ts', 'index.html']);
    expect(
      within(screen.getByRole('treeitem', { name: 'components' })).getByRole('treeitem', { name: 'Foo.vue' }),
    ).toBeInTheDocument();
  });

  it('marks the clicked file as selected', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'main.ts' }));

    expect(store.activePath).toBe('src/main.ts');
    expect(screen.getByRole('treeitem', { name: 'main.ts' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('treeitem', { name: 'index.html' })).toHaveAttribute('aria-selected', 'false');
  });

  it('collapses and expands a folder', async () => {
    const { user } = setup();
    const src = screen.getByRole('treeitem', { name: 'src' });

    expect(src).toHaveAttribute('aria-expanded', 'true');

    await user.click(screen.getByRole('button', { name: 'src' }));

    expect(src).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('treeitem', { name: 'main.ts' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'src' }));

    expect(screen.getByRole('treeitem', { name: 'main.ts' })).toBeInTheDocument();
  });

  it('creates a file at the root, including missing folders, and opens it', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'New file' }));
    await user.type(await screen.findByRole('textbox', { name: 'New file name' }), 'src/utils/sum.ts{Enter}');

    expect(store.files.at(-1)).toEqual({ path: 'src/utils/sum.ts', content: '' });
    expect(store.activePath).toBe('src/utils/sum.ts');
    expect(screen.getByRole('treeitem', { name: 'sum.ts' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
  });

  it('creates a file inside a folder, expanding it first', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'components' }));
    await user.click(screen.getByRole('button', { name: 'New file in components' }));
    await user.type(screen.getByRole('textbox', { name: 'New file name' }), 'Bar.vue{Enter}');

    expect(store.files.at(-1)?.path).toBe('src/components/Bar.vue');
    expect(screen.getByRole('treeitem', { name: 'Bar.vue' })).toBeInTheDocument();
  });

  it('creates an empty folder', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'New folder in src' }));
    await user.type(screen.getByRole('textbox', { name: 'New folder name' }), 'assets{Enter}');

    expect(store.folders).toContain('src/assets');
    expect(screen.getByRole('treeitem', { name: 'assets' })).toBeInTheDocument();
  });

  it('shows why a name is rejected and keeps the input open', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'New file' }));
    await user.type(await screen.findByRole('textbox', { name: 'New file name' }), 'index.html{Enter}');

    expect(screen.getByRole('alert')).toHaveTextContent('already exists');
    expect(screen.getByRole('textbox', { name: 'New file name' })).toBeInTheDocument();
    expect(store.files).toHaveLength(3);
  });

  it('cancels with Escape without changing the project', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'New folder' }));
    await user.type(await screen.findByRole('textbox', { name: 'New folder name' }), 'docs{Escape}');

    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
    expect(store.folders).toEqual(['public']);
  });

  it('renames a file, starting from its current name', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Rename main.ts' }));

    const input = screen.getByRole('textbox', { name: 'Rename main.ts' });

    expect(input).toHaveValue('main.ts');

    await user.clear(input);
    await user.type(input, 'entry.ts{Enter}');

    expect(store.files.map(file => file.path)).toContain('src/entry.ts');
    expect(screen.getByRole('treeitem', { name: 'entry.ts' })).toBeInTheDocument();
  });

  it('renames a folder together with its files', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Rename src' }));
    await user.clear(screen.getByRole('textbox', { name: 'Rename src' }));
    await user.type(screen.getByRole('textbox', { name: 'Rename src' }), 'app{Enter}');

    expect(store.files.map(file => file.path)).toEqual(['index.html', 'app/main.ts', 'app/components/Foo.vue']);
  });

  it('deletes only after confirming', async () => {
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
});
