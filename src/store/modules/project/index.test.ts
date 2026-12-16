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

describe('專案 store', () => {
  it('一開始是空的', () => {
    setActivePinia(createPinia());

    const store = useProjectStore();

    expect(store.files).toEqual([]);
    expect(store.folders).toEqual([]);
  });

  it('一併提供檔案與資料夾，每次變更後都是新的物件', () => {
    const store = setup();
    const before = store.entries;

    expect(before).toEqual({ files: FILES, folders: [] });

    store.createFolder('public');

    expect(store.entries).toEqual({ files: FILES, folders: ['public'] });
    expect(store.entries).not.toBe(before);
  });

  it('取代整個專案', () => {
    const store = setup();

    store.setProject({ files: [{ path: 'README.md', content: '# hi' }], folders: ['docs'] });

    expect(store.files).toEqual([{ path: 'README.md', content: '# hi' }]);
    expect(store.folders).toEqual(['docs']);
  });

  it('新增檔案且不回報錯誤', () => {
    const store = setup();

    expect(store.createFile('src/components/Foo.vue', '<template />')).toBeNull();
    expect(store.files.at(-1)).toEqual({ path: 'src/components/Foo.vue', content: '<template />' });
  });

  it('新增空資料夾', () => {
    const store = setup();

    expect(store.createFolder('public')).toBeNull();
    expect(store.folders).toEqual(['public']);
  });

  it('更新檔案的內容', () => {
    const store = setup();

    expect(store.updateFileContent('src/main.ts', 'next')).toBeNull();
    expect(store.files[1]).toEqual({ path: 'src/main.ts', content: 'next' });
  });

  it('資料夾連同裡面的檔案一起改名', () => {
    const store = setup();

    expect(store.renameEntry('src', 'app')).toBeNull();
    expect(store.files.map(file => file.path)).toEqual(['index.html', 'app/main.ts']);
  });

  it('刪除檔案後，原資料夾保留為空資料夾', () => {
    const store = setup();

    expect(store.deleteEntry('src/main.ts')).toBeNull();
    expect(store.files).toEqual([FILES[0]]);
    expect(store.folders).toEqual(['src']);
  });

  describe('作用中的檔案', () => {
    it('選取之前沒有作用中的檔案', () => {
      const store = setup();

      expect(store.activePath).toBeNull();

      store.setActivePath('src/main.ts');

      expect(store.activePath).toBe('src/main.ts');
    });

    it('忽略不是檔案的路徑', () => {
      const store = setup();

      store.setActivePath('src');
      store.setActivePath('missing.ts');

      expect(store.activePath).toBeNull();
    });

    it.each([
      { input: './foo.js', path: 'foo.js' },
      { input: '/foo.js', path: 'foo.js' },
      { input: 'foo.js ', path: 'foo.js' },
      { input: 'src//bar.js', path: 'src/bar.js' },
    ])('以使用者輸入的原始路徑「$input」新增檔案後，可以直接切到 $path', ({ input, path }) => {
      const store = setup();

      store.setActivePath('index.html');
      store.createFile(input);
      store.setActivePath(input);

      expect(store.activePath).toBe(path);
      expect(store.openPaths).toEqual(['index.html', path]);
    });

    it('作用中的檔案或其資料夾改名時跟著更新', () => {
      const store = setup();

      store.setActivePath('src/main.ts');
      store.renameEntry('src/main.ts', 'src/entry.ts');

      expect(store.activePath).toBe('src/entry.ts');

      store.renameEntry('src', './app/');

      expect(store.activePath).toBe('app/entry.ts');
    });

    it('作用中的檔案被刪除或專案被取代時清空', () => {
      const store = setup();

      store.setActivePath('src/main.ts');
      store.deleteEntry('src');

      expect(store.activePath).toBeNull();

      store.setActivePath('index.html');
      store.setProject({ files: [{ path: 'README.md', content: '' }], folders: [] });

      expect(store.activePath).toBeNull();
    });

    it('其他項目變更時維持作用中的檔案', () => {
      const store = setup();

      store.setActivePath('index.html');
      store.deleteEntry('src/main.ts');
      store.updateFileContent('index.html', 'next');

      expect(store.activePath).toBe('index.html');
    });
  });

  describe('開啟的檔案', () => {
    it('檔案第一次成為作用中時開成分頁', () => {
      const store = setup();

      store.setActivePath('src/main.ts');
      store.setActivePath('index.html');
      store.setActivePath('src/main.ts');

      expect(store.openPaths).toEqual(['src/main.ts', 'index.html']);
      expect(store.activePath).toBe('src/main.ts');
    });

    it('關閉非作用中的分頁不影響作用中的檔案', () => {
      const store = setup();

      store.setActivePath('src/main.ts');
      store.setActivePath('index.html');
      store.closeFile('src/main.ts');

      expect(store.openPaths).toEqual(['index.html']);
      expect(store.activePath).toBe('index.html');
    });

    it('關閉作用中的分頁時切到相鄰的分頁', () => {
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

    it('檔案或資料夾改名時，分頁留在原位', () => {
      const store = setup();

      store.setActivePath('src/main.ts');
      store.setActivePath('index.html');
      store.renameEntry('src', 'app');

      expect(store.openPaths).toEqual(['app/main.ts', 'index.html']);
      expect(store.activePath).toBe('index.html');
    });

    it('移除被刪除檔案的分頁，並退回剩下的最後一個分頁', () => {
      const store = setup();

      store.setActivePath('index.html');
      store.setActivePath('src/main.ts');
      store.deleteEntry('src');

      expect(store.openPaths).toEqual(['index.html']);
      expect(store.activePath).toBe('index.html');
    });

    it('專案被取代時關閉所有分頁', () => {
      const store = setup();

      store.setActivePath('index.html');
      store.setProject({ files: [{ path: 'README.md', content: '' }], folders: [] });

      expect(store.openPaths).toEqual([]);
    });
  });

  it('操作失敗時回傳錯誤，專案維持原樣', () => {
    const store = setup();

    expect(store.createFile('index.html')).toBe('already-exists');
    expect(store.renameEntry('missing.ts', 'a.ts')).toBe('not-found');
    expect(store.createFolder('../outside')).toBe('invalid-path');
    expect(store.files).toEqual(FILES);
    expect(store.folders).toEqual([]);
  });
});
