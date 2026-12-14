import { diffProjectEntries } from '.';
import type { ProjectEntries } from '@/types/project';

const BASE: ProjectEntries = {
  files: [
    { path: 'index.html', content: 'html' },
    { path: 'src/main.ts', content: 'main' },
    { path: 'src/components/Foo.vue', content: 'foo' },
  ],
  folders: ['public'],
};

function withFiles(files: ProjectEntries['files'], folders = BASE.folders): ProjectEntries {
  return { files, folders };
}

describe('diffProjectEntries', () => {
  it('returns no operations when nothing changed', () => {
    expect(diffProjectEntries(BASE, BASE)).toEqual([]);
    expect(diffProjectEntries(BASE, { files: [...BASE.files], folders: [...BASE.folders] })).toEqual([]);
  });

  it('writes only the files whose content changed', () => {
    const next = withFiles(BASE.files.map(file => (file.path === 'src/main.ts' ? { ...file, content: 'next' } : file)));

    expect(diffProjectEntries(BASE, next)).toEqual([{ type: 'write', path: 'src/main.ts', content: 'next' }]);
  });

  it('creates only the deepest missing folder before writing a new file into it', () => {
    const next = withFiles([...BASE.files, { path: 'src/utils/math/sum.ts', content: 'sum' }]);

    expect(diffProjectEntries(BASE, next)).toEqual([
      { type: 'mkdir', path: 'src/utils/math' },
      { type: 'write', path: 'src/utils/math/sum.ts', content: 'sum' },
    ]);
  });

  it('creates new empty folders', () => {
    const next = withFiles(BASE.files, ['public', 'src/assets']);

    expect(diffProjectEntries(BASE, next)).toEqual([{ type: 'mkdir', path: 'src/assets' }]);
  });

  it('removes a deleted file', () => {
    const next = withFiles(BASE.files.filter(file => file.path !== 'index.html'));

    expect(diffProjectEntries(BASE, next)).toEqual([{ type: 'remove', path: 'index.html' }]);
  });

  it('removes a deleted folder once, not each entry below it', () => {
    const next = withFiles([{ path: 'index.html', content: 'html' }]);

    expect(diffProjectEntries(BASE, next)).toEqual([{ type: 'remove', path: 'src' }]);
  });

  it('removes a deleted empty folder', () => {
    expect(diffProjectEntries(BASE, withFiles(BASE.files, []))).toEqual([{ type: 'remove', path: 'public' }]);
  });

  it('treats a rename as writing the new path and removing the old one', () => {
    const next = withFiles(
      BASE.files.map(file => (file.path === 'src/main.ts' ? { ...file, path: 'src/entry.ts' } : file)),
    );

    expect(diffProjectEntries(BASE, next)).toEqual([
      { type: 'write', path: 'src/entry.ts', content: 'main' },
      { type: 'remove', path: 'src/main.ts' },
    ]);
  });

  it('moves a whole folder by creating the new tree and removing the old root', () => {
    const next = withFiles([
      { path: 'index.html', content: 'html' },
      { path: 'app/main.ts', content: 'main' },
      { path: 'app/components/Foo.vue', content: 'foo' },
    ]);

    expect(diffProjectEntries(BASE, next)).toEqual([
      { type: 'mkdir', path: 'app/components' },
      { type: 'write', path: 'app/main.ts', content: 'main' },
      { type: 'write', path: 'app/components/Foo.vue', content: 'foo' },
      { type: 'remove', path: 'src' },
    ]);
  });

  it('removes the old entry first when a path changes between file and folder', () => {
    const next = withFiles(
      [...BASE.files.filter(file => file.path !== 'index.html'), { path: 'public/a.txt', content: 'a' }],
      [],
    );
    const swapped = withFiles(
      [...next.files.filter(file => file.path !== 'public/a.txt'), { path: 'public', content: 'now a file' }],
      [],
    );

    expect(diffProjectEntries(next, swapped)).toEqual([
      { type: 'remove', path: 'public' },
      { type: 'write', path: 'public', content: 'now a file' },
    ]);
  });
});
