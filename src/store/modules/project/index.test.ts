import { createPinia, setActivePinia } from 'pinia';
import { useProjectStore } from '.';

const FILES = [
  { path: 'index.html', content: '<div id="app"></div>' },
  { path: 'src/main.ts', content: 'main' },
];

function setup() {
  setActivePinia(createPinia());

  const store = useProjectStore();

  store.setProject({ files: FILES, folders: [] });

  return store;
}

describe('project store', () => {
  it('starts empty', () => {
    setActivePinia(createPinia());

    const store = useProjectStore();

    expect(store.files).toEqual([]);
    expect(store.folders).toEqual([]);
  });

  it('exposes files and folders together, as a new object after every change', () => {
    const store = setup();
    const before = store.entries;

    expect(before).toEqual({ files: FILES, folders: [] });

    store.createFolder('public');

    expect(store.entries).toEqual({ files: FILES, folders: ['public'] });
    expect(store.entries).not.toBe(before);
  });

  it('replaces the whole project', () => {
    const store = setup();

    store.setProject({ files: [{ path: 'README.md', content: '# hi' }], folders: ['docs'] });

    expect(store.files).toEqual([{ path: 'README.md', content: '# hi' }]);
    expect(store.folders).toEqual(['docs']);
  });

  it('creates a file and reports no error', () => {
    const store = setup();

    expect(store.createFile('src/components/Foo.vue', '<template />')).toBeNull();
    expect(store.files.at(-1)).toEqual({ path: 'src/components/Foo.vue', content: '<template />' });
  });

  it('creates an empty folder', () => {
    const store = setup();

    expect(store.createFolder('public')).toBeNull();
    expect(store.folders).toEqual(['public']);
  });

  it('updates the content of a file', () => {
    const store = setup();

    expect(store.updateFileContent('src/main.ts', 'next')).toBeNull();
    expect(store.files[1]).toEqual({ path: 'src/main.ts', content: 'next' });
  });

  it('renames a folder with its files', () => {
    const store = setup();

    expect(store.renameEntry('src', 'app')).toBeNull();
    expect(store.files.map(file => file.path)).toEqual(['index.html', 'app/main.ts']);
  });

  it('deletes a file and keeps its folder as an empty folder', () => {
    const store = setup();

    expect(store.deleteEntry('src/main.ts')).toBeNull();
    expect(store.files).toEqual([FILES[0]]);
    expect(store.folders).toEqual(['src']);
  });

  describe('active file', () => {
    it('has no active file until one is selected', () => {
      const store = setup();

      expect(store.activePath).toBeNull();

      store.setActivePath('src/main.ts');

      expect(store.activePath).toBe('src/main.ts');
    });

    it('ignores paths that are not files', () => {
      const store = setup();

      store.setActivePath('src');
      store.setActivePath('missing.ts');

      expect(store.activePath).toBeNull();
    });

    it('follows the active file when it or its folder is renamed', () => {
      const store = setup();

      store.setActivePath('src/main.ts');
      store.renameEntry('src/main.ts', 'src/entry.ts');

      expect(store.activePath).toBe('src/entry.ts');

      store.renameEntry('src', './app/');

      expect(store.activePath).toBe('app/entry.ts');
    });

    it('clears the active file when it is deleted or the project is replaced', () => {
      const store = setup();

      store.setActivePath('src/main.ts');
      store.deleteEntry('src');

      expect(store.activePath).toBeNull();

      store.setActivePath('index.html');
      store.setProject({ files: [{ path: 'README.md', content: '' }], folders: [] });

      expect(store.activePath).toBeNull();
    });

    it('keeps the active file when another entry changes', () => {
      const store = setup();

      store.setActivePath('index.html');
      store.deleteEntry('src/main.ts');
      store.updateFileContent('index.html', 'next');

      expect(store.activePath).toBe('index.html');
    });
  });

  describe('open files', () => {
    it('opens a file as a tab the first time it becomes active', () => {
      const store = setup();

      store.setActivePath('src/main.ts');
      store.setActivePath('index.html');
      store.setActivePath('src/main.ts');

      expect(store.openPaths).toEqual(['src/main.ts', 'index.html']);
      expect(store.activePath).toBe('src/main.ts');
    });

    it('closes an inactive tab without changing the active file', () => {
      const store = setup();

      store.setActivePath('src/main.ts');
      store.setActivePath('index.html');
      store.closeFile('src/main.ts');

      expect(store.openPaths).toEqual(['index.html']);
      expect(store.activePath).toBe('index.html');
    });

    it('activates the neighbouring tab when the active one is closed', () => {
      const store = setup();

      store.createFile('a.ts');
      store.setActivePath('index.html');
      store.setActivePath('src/main.ts');
      store.setActivePath('a.ts');

      store.setActivePath('src/main.ts');
      store.closeFile('src/main.ts');

      expect(store.activePath).toBe('a.ts');

      store.closeFile('a.ts');

      expect(store.activePath).toBe('index.html');

      store.closeFile('index.html');

      expect(store.activePath).toBeNull();
      expect(store.openPaths).toEqual([]);
    });

    it('keeps tabs in place when their file or folder is renamed', () => {
      const store = setup();

      store.setActivePath('src/main.ts');
      store.setActivePath('index.html');
      store.renameEntry('src', 'app');

      expect(store.openPaths).toEqual(['app/main.ts', 'index.html']);
      expect(store.activePath).toBe('index.html');
    });

    it('drops the tabs of deleted files and falls back to the last remaining tab', () => {
      const store = setup();

      store.setActivePath('index.html');
      store.setActivePath('src/main.ts');
      store.deleteEntry('src');

      expect(store.openPaths).toEqual(['index.html']);
      expect(store.activePath).toBe('index.html');
    });

    it('closes every tab when the project is replaced', () => {
      const store = setup();

      store.setActivePath('index.html');
      store.setProject({ files: [{ path: 'README.md', content: '' }], folders: [] });

      expect(store.openPaths).toEqual([]);
    });
  });

  it('returns the error and leaves the project untouched when an operation fails', () => {
    const store = setup();

    expect(store.createFile('index.html')).toBe('already-exists');
    expect(store.renameEntry('missing.ts', 'a.ts')).toBe('not-found');
    expect(store.createFolder('../outside')).toBe('invalid-path');
    expect(store.files).toEqual(FILES);
    expect(store.folders).toEqual([]);
  });
});
