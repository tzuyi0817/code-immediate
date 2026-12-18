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
  it('沒有變更時不回傳任何操作', () => {
    expect(diffProjectEntries(BASE, BASE)).toEqual([]);
    expect(diffProjectEntries(BASE, { files: [...BASE.files], folders: [...BASE.folders] })).toEqual([]);
  });

  it('只寫入內容有變更的檔案', () => {
    const next = withFiles(BASE.files.map(file => (file.path === 'src/main.ts' ? { ...file, content: 'next' } : file)));

    expect(diffProjectEntries(BASE, next)).toEqual([{ type: 'write', path: 'src/main.ts', content: 'next' }]);
  });

  it('寫入新檔案前，只建立缺少的最深層資料夾', () => {
    const next = withFiles([...BASE.files, { path: 'src/utils/math/sum.ts', content: 'sum' }]);

    expect(diffProjectEntries(BASE, next)).toEqual([
      { type: 'mkdir', path: 'src/utils/math' },
      { type: 'write', path: 'src/utils/math/sum.ts', content: 'sum' },
    ]);
  });

  it('建立新的空資料夾', () => {
    const next = withFiles(BASE.files, ['public', 'src/assets']);

    expect(diffProjectEntries(BASE, next)).toEqual([{ type: 'mkdir', path: 'src/assets' }]);
  });

  it('移除被刪除的檔案', () => {
    const next = withFiles(BASE.files.filter(file => file.path !== 'index.html'));

    expect(diffProjectEntries(BASE, next)).toEqual([{ type: 'remove', path: 'index.html' }]);
  });

  it('被刪除的資料夾只移除一次，不逐一移除底下的項目', () => {
    const next = withFiles([{ path: 'index.html', content: 'html' }]);

    expect(diffProjectEntries(BASE, next)).toEqual([{ type: 'remove', path: 'src' }]);
  });

  it('移除被刪除的空資料夾', () => {
    expect(diffProjectEntries(BASE, withFiles(BASE.files, []))).toEqual([{ type: 'remove', path: 'public' }]);
  });

  it('改名視為寫入新路徑並移除舊路徑', () => {
    const next = withFiles(
      BASE.files.map(file => (file.path === 'src/main.ts' ? { ...file, path: 'src/entry.ts' } : file)),
    );

    expect(diffProjectEntries(BASE, next)).toEqual([
      { type: 'write', path: 'src/entry.ts', content: 'main' },
      { type: 'remove', path: 'src/main.ts' },
    ]);
  });

  it('搬移整個資料夾時，建立新的樹並移除舊的根', () => {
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

  it('路徑在檔案與資料夾之間互換時，先移除舊項目', () => {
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
