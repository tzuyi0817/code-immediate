import {
  createFile,
  createFolder,
  deleteEntry,
  getEntryKind,
  listFolderPaths,
  renameEntry,
  updateFileContent,
} from '.';
import type { ProjectEntries, ProjectEntriesResult } from '@/types/project';

const BASE: ProjectEntries = {
  files: [
    { path: 'index.html', content: '<div id="app"></div>' },
    { path: 'src/main.ts', content: 'main' },
    { path: 'src/components/Foo.vue', content: 'foo' },
  ],
  folders: ['public'],
};

function unwrap(result: ProjectEntriesResult) {
  if (!result.ok) throw new Error(`expected ok, got ${result.error}`);

  return result.entries;
}

function paths(entries: ProjectEntries) {
  return entries.files.map(file => file.path);
}

describe('listFolderPaths', () => {
  it('列出空資料夾與由路徑推導出的每個資料夾，各一次', () => {
    const entries: ProjectEntries = { ...BASE, folders: ['public', 'assets/fonts'] };

    expect(listFolderPaths(entries)).toEqual(new Set(['assets', 'assets/fonts', 'public', 'src', 'src/components']));
  });
});

describe('getEntryKind', () => {
  it('分辨檔案、推導出的資料夾、空資料夾與不存在的路徑', () => {
    expect(getEntryKind(BASE, 'src/main.ts')).toBe('file');
    expect(getEntryKind(BASE, 'src/components')).toBe('folder');
    expect(getEntryKind(BASE, 'public')).toBe('folder');
    expect(getEntryKind(BASE, 'src/missing.ts')).toBeNull();
    expect(getEntryKind(BASE, 'sr')).toBeNull();
  });
});

describe('createFile', () => {
  it('附加一個空檔案，不改動輸入', () => {
    const entries = unwrap(createFile(BASE, 'src/components/Bar.vue'));

    expect(paths(entries)).toEqual(['index.html', 'src/main.ts', 'src/components/Foo.vue', 'src/components/Bar.vue']);
    expect(entries.files.at(-1)?.content).toBe('');
    expect(BASE.files).toHaveLength(3);
  });

  it('正規化路徑並接受初始內容', () => {
    const entries = unwrap(createFile(BASE, './src//utils/sum.ts', 'export {}'));

    expect(entries.files.at(-1)).toEqual({ path: 'src/utils/sum.ts', content: 'export {}' });
  });

  it('資料夾有內容後移除空資料夾的紀錄', () => {
    const entries = unwrap(createFile(BASE, 'public/robots.txt'));

    expect(entries.folders).toEqual([]);
  });

  it.each([
    ['invalid-path', '../secret.ts'],
    ['invalid-path', ''],
    ['already-exists', 'src/main.ts'],
    ['already-exists', 'src/components'],
    ['already-exists', 'public'],
    ['parent-is-file', 'src/main.ts/nested.ts'],
  ])('%j 會以 %s 失敗', (error, path) => {
    expect(createFile(BASE, path)).toEqual({ ok: false, error });
  });
});

describe('根目錄的 dist', () => {
  it('不能建立成檔案，也不能把檔案改名過去', () => {
    expect(createFile(BASE, 'dist')).toEqual({ ok: false, error: 'invalid-path' });
    expect(createFile(BASE, './dist/')).toEqual({ ok: false, error: 'invalid-path' });
    expect(renameEntry(BASE, 'index.html', 'dist')).toEqual({ ok: false, error: 'invalid-path' });
  });

  it('已經有 dist 資料夾時，回報的是名稱重複', () => {
    const entries = unwrap(createFolder(BASE, 'dist'));

    expect(createFile(entries, 'dist')).toEqual({ ok: false, error: 'already-exists' });
  });

  it('資料夾、底下的檔案與其他位置的 dist 不受影響', () => {
    expect(createFolder(BASE, 'dist').ok).toBe(true);
    expect(createFile(BASE, 'dist/index.js').ok).toBe(true);
    expect(createFile(BASE, 'src/dist').ok).toBe(true);
    expect(createFile(BASE, 'dist.ts').ok).toBe(true);
    expect(renameEntry(BASE, 'public', 'dist').ok).toBe(true);
  });
});

describe('createFolder', () => {
  it('記錄新的空資料夾', () => {
    const entries = unwrap(createFolder(BASE, 'src/utils/'));

    expect(entries.folders).toEqual(['public', 'src/utils']);
    expect(entries.files).toBe(BASE.files);
  });

  it('一串空資料夾只保留最深的一層', () => {
    const entries = unwrap(createFolder(BASE, 'public/images'));

    expect(entries.folders).toEqual(['public/images']);
  });

  it.each([
    ['invalid-path', 'node_modules'],
    ['already-exists', 'src'],
    ['already-exists', 'public'],
    ['already-exists', 'index.html'],
    ['parent-is-file', 'index.html/assets'],
  ])('%j 會以 %s 失敗', (error, path) => {
    expect(createFolder(BASE, path)).toEqual({ ok: false, error });
  });
});

describe('updateFileContent', () => {
  it('只取代目標檔案的內容', () => {
    const entries = unwrap(updateFileContent(BASE, 'src/main.ts', 'next'));

    expect(entries.files[1]).toEqual({ path: 'src/main.ts', content: 'next' });
    expect(entries.files[0]).toBe(BASE.files[0]);
    expect(BASE.files[1]?.content).toBe('main');
  });

  it('路徑不是檔案時失敗', () => {
    expect(updateFileContent(BASE, 'src', 'x')).toEqual({ ok: false, error: 'not-found' });
    expect(updateFileContent(BASE, 'nope.ts', 'x')).toEqual({ ok: false, error: 'not-found' });
  });
});

describe('renameEntry', () => {
  it('檔案在原位置改名並保留內容', () => {
    const entries = unwrap(renameEntry(BASE, 'src/main.ts', 'src/entry.ts'));

    expect(paths(entries)).toEqual(['index.html', 'src/entry.ts', 'src/components/Foo.vue']);
    expect(entries.files[1]?.content).toBe('main');
  });

  it('最後一個檔案移走後，舊資料夾保留為空資料夾', () => {
    const entries = unwrap(renameEntry(BASE, 'src/components/Foo.vue', 'src/Foo.vue'));

    expect(paths(entries)).toContain('src/Foo.vue');
    expect(entries.folders).toEqual(['public', 'src/components']);
  });

  it('資料夾連同底下的所有項目一起改名', () => {
    const withEmpty = unwrap(createFolder(BASE, 'src/assets'));
    const entries = unwrap(renameEntry(withEmpty, 'src', 'app'));

    expect(paths(entries)).toEqual(['index.html', 'app/main.ts', 'app/components/Foo.vue']);
    expect(entries.folders).toEqual(['public', 'app/assets']);
  });

  it('空資料夾改名', () => {
    const entries = unwrap(renameEntry(BASE, 'public', 'static'));

    expect(entries.folders).toEqual(['static']);
  });

  it('改成相同的路徑視為沒有變更', () => {
    expect(unwrap(renameEntry(BASE, 'src/main.ts', './src/main.ts'))).toBe(BASE);
  });

  it.each([
    ['not-found', 'src/missing.ts', 'src/a.ts'],
    ['invalid-path', 'src/main.ts', 'src/..'],
    ['already-exists', 'src/main.ts', 'index.html'],
    ['already-exists', 'src/main.ts', 'src/components'],
    ['already-exists', 'src', 'public'],
    ['parent-is-file', 'src/main.ts', 'index.html/main.ts'],
    ['into-itself', 'src', 'src/components/src'],
  ])('把 %j 改名為 %j 會以 %s 失敗', (error, from, to) => {
    expect(renameEntry(BASE, from, to)).toEqual({ ok: false, error });
  });
});

describe('deleteEntry', () => {
  it('移除檔案', () => {
    const entries = unwrap(deleteEntry(BASE, 'index.html'));

    expect(paths(entries)).toEqual(['src/main.ts', 'src/components/Foo.vue']);
    expect(entries.folders).toEqual(['public']);
  });

  it('最後一個檔案被移除後，資料夾保留為空資料夾', () => {
    const entries = unwrap(deleteEntry(BASE, 'src/components/Foo.vue'));

    expect(entries.folders).toEqual(['public', 'src/components']);
  });

  it('移除資料夾與底下的所有項目，並保留上層資料夾', () => {
    const entries = unwrap(deleteEntry(BASE, 'src/components'));

    expect(paths(entries)).toEqual(['index.html', 'src/main.ts']);
    expect(entries.folders).toEqual(['public']);
  });

  it('完整移除最上層的資料夾', () => {
    const entries = unwrap(deleteEntry(BASE, 'src'));

    expect(paths(entries)).toEqual(['index.html']);
    expect(entries.folders).toEqual(['public']);
  });

  it('移除空資料夾', () => {
    expect(unwrap(deleteEntry(BASE, 'public')).folders).toEqual([]);
  });

  it('路徑不存在時失敗', () => {
    expect(deleteEntry(BASE, 'src/missing.ts')).toEqual({ ok: false, error: 'not-found' });
  });
});
