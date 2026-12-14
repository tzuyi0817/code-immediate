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
  it('lists empty folders and every folder derived from a path, once each', () => {
    const entries: ProjectEntries = { ...BASE, folders: ['public', 'assets/fonts'] };

    expect(listFolderPaths(entries)).toEqual(new Set(['assets', 'assets/fonts', 'public', 'src', 'src/components']));
  });
});

describe('getEntryKind', () => {
  it('distinguishes files, derived folders, empty folders and missing paths', () => {
    expect(getEntryKind(BASE, 'src/main.ts')).toBe('file');
    expect(getEntryKind(BASE, 'src/components')).toBe('folder');
    expect(getEntryKind(BASE, 'public')).toBe('folder');
    expect(getEntryKind(BASE, 'src/missing.ts')).toBeNull();
    expect(getEntryKind(BASE, 'sr')).toBeNull();
  });
});

describe('createFile', () => {
  it('appends an empty file without touching the input', () => {
    const entries = unwrap(createFile(BASE, 'src/components/Bar.vue'));

    expect(paths(entries)).toEqual(['index.html', 'src/main.ts', 'src/components/Foo.vue', 'src/components/Bar.vue']);
    expect(entries.files.at(-1)?.content).toBe('');
    expect(BASE.files).toHaveLength(3);
  });

  it('normalizes the path and accepts initial content', () => {
    const entries = unwrap(createFile(BASE, './src//utils/sum.ts', 'export {}'));

    expect(entries.files.at(-1)).toEqual({ path: 'src/utils/sum.ts', content: 'export {}' });
  });

  it('drops the empty-folder record once the folder has content', () => {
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
  ])('fails with %s for %j', (error, path) => {
    expect(createFile(BASE, path)).toEqual({ ok: false, error });
  });
});

describe('createFolder', () => {
  it('records a new empty folder', () => {
    const entries = unwrap(createFolder(BASE, 'src/utils/'));

    expect(entries.folders).toEqual(['public', 'src/utils']);
    expect(entries.files).toBe(BASE.files);
  });

  it('keeps only the deepest empty folder of a chain', () => {
    const entries = unwrap(createFolder(BASE, 'public/images'));

    expect(entries.folders).toEqual(['public/images']);
  });

  it.each([
    ['invalid-path', 'node_modules'],
    ['already-exists', 'src'],
    ['already-exists', 'public'],
    ['already-exists', 'index.html'],
    ['parent-is-file', 'index.html/assets'],
  ])('fails with %s for %j', (error, path) => {
    expect(createFolder(BASE, path)).toEqual({ ok: false, error });
  });
});

describe('updateFileContent', () => {
  it('replaces only the content of the target file', () => {
    const entries = unwrap(updateFileContent(BASE, 'src/main.ts', 'next'));

    expect(entries.files[1]).toEqual({ path: 'src/main.ts', content: 'next' });
    expect(entries.files[0]).toBe(BASE.files[0]);
    expect(BASE.files[1]?.content).toBe('main');
  });

  it('fails when the path is not a file', () => {
    expect(updateFileContent(BASE, 'src', 'x')).toEqual({ ok: false, error: 'not-found' });
    expect(updateFileContent(BASE, 'nope.ts', 'x')).toEqual({ ok: false, error: 'not-found' });
  });
});

describe('renameEntry', () => {
  it('renames a file in place and keeps its content', () => {
    const entries = unwrap(renameEntry(BASE, 'src/main.ts', 'src/entry.ts'));

    expect(paths(entries)).toEqual(['index.html', 'src/entry.ts', 'src/components/Foo.vue']);
    expect(entries.files[1]?.content).toBe('main');
  });

  it('keeps the old folder as an empty folder when its last file moves away', () => {
    const entries = unwrap(renameEntry(BASE, 'src/components/Foo.vue', 'src/Foo.vue'));

    expect(paths(entries)).toContain('src/Foo.vue');
    expect(entries.folders).toEqual(['public', 'src/components']);
  });

  it('renames a folder together with everything below it', () => {
    const withEmpty = unwrap(createFolder(BASE, 'src/assets'));
    const entries = unwrap(renameEntry(withEmpty, 'src', 'app'));

    expect(paths(entries)).toEqual(['index.html', 'app/main.ts', 'app/components/Foo.vue']);
    expect(entries.folders).toEqual(['public', 'app/assets']);
  });

  it('renames an empty folder', () => {
    const entries = unwrap(renameEntry(BASE, 'public', 'static'));

    expect(entries.folders).toEqual(['static']);
  });

  it('treats renaming to the same path as a no-op', () => {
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
  ])('fails with %s when renaming %j to %j', (error, from, to) => {
    expect(renameEntry(BASE, from, to)).toEqual({ ok: false, error });
  });
});

describe('deleteEntry', () => {
  it('removes a file', () => {
    const entries = unwrap(deleteEntry(BASE, 'index.html'));

    expect(paths(entries)).toEqual(['src/main.ts', 'src/components/Foo.vue']);
    expect(entries.folders).toEqual(['public']);
  });

  it('keeps the folder as an empty folder when its last file is removed', () => {
    const entries = unwrap(deleteEntry(BASE, 'src/components/Foo.vue'));

    expect(entries.folders).toEqual(['public', 'src/components']);
  });

  it('removes a folder with everything below it and keeps its parent', () => {
    const entries = unwrap(deleteEntry(BASE, 'src/components'));

    expect(paths(entries)).toEqual(['index.html', 'src/main.ts']);
    expect(entries.folders).toEqual(['public']);
  });

  it('removes a top-level folder entirely', () => {
    const entries = unwrap(deleteEntry(BASE, 'src'));

    expect(paths(entries)).toEqual(['index.html']);
    expect(entries.folders).toEqual(['public']);
  });

  it('removes an empty folder', () => {
    expect(unwrap(deleteEntry(BASE, 'public')).folders).toEqual([]);
  });

  it('fails when the path does not exist', () => {
    expect(deleteEntry(BASE, 'src/missing.ts')).toEqual({ ok: false, error: 'not-found' });
  });
});
