import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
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
  it('shows one tab per open file in opening order and marks the active one', () => {
    setup();

    const tabs = screen.getAllByRole('tab');

    expect(tabs.map(tab => tab.textContent?.trim())).toEqual(['main.ts', 'index.html']);
    expect(screen.getByRole('tab', { name: 'main.ts' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'index.html' })).toHaveAttribute('aria-selected', 'true');
  });

  it('renders nothing to select when no file is open', () => {
    setup([]);

    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('switches to the clicked tab', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('tab', { name: 'main.ts' }));

    expect(store.activePath).toBe('src/main.ts');
    expect(screen.getByRole('tab', { name: 'main.ts' })).toHaveAttribute('aria-selected', 'true');
  });

  it('closes a tab from its close button', async () => {
    const { store, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Close index.html' }));

    expect(store.openPaths).toEqual(['src/main.ts']);
    expect(store.activePath).toBe('src/main.ts');
    expect(screen.queryByRole('tab', { name: 'index.html' })).not.toBeInTheDocument();
  });

  it('adds the folder to tabs that share a file name', () => {
    setup(['src/index.ts', 'src/utils/index.ts', 'src/main.ts']);

    expect(screen.getByRole('tab', { name: 'index.ts src' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'index.ts src/utils' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'main.ts' })).toBeInTheDocument();
  });
});
