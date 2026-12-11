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

  it('returns the error and leaves the project untouched when an operation fails', () => {
    const store = setup();

    expect(store.createFile('index.html')).toBe('already-exists');
    expect(store.renameEntry('missing.ts', 'a.ts')).toBe('not-found');
    expect(store.createFolder('../outside')).toBe('invalid-path');
    expect(store.files).toEqual(FILES);
    expect(store.folders).toEqual([]);
  });
});
