import { createFakeDisk } from '@/test-utils/mocks/web-container';
import { isIgnoredPath, scanProjectEntries } from '.';

describe('isIgnoredPath', () => {
  it.each([
    'node_modules',
    'node_modules/vite/package.json',
    'packages/app/node_modules/a.js',
    '.git/HEAD',
    '.code-immediate/vite.config.mjs',
  ])('%s 不屬於專案內容', path => {
    expect(isIgnoredPath(path)).toBe(true);
  });

  it.each(['package.json', 'src/main.ts', 'src/node_modules.ts', '.gitignore'])('%s 屬於專案內容', path => {
    expect(isIgnoredPath(path)).toBe(false);
  });
});

describe('scanProjectEntries', () => {
  it('讀出所有檔案，包含巢狀資料夾裡的', async () => {
    const disk = createFakeDisk({ 'package.json': '{}', 'src/main.ts': 'main', 'src/utils/sum.ts': 'sum' });
    const entries = await scanProjectEntries(disk);

    expect(entries.files).toHaveLength(3);
    expect(entries.files).toEqual(
      expect.arrayContaining([
        { path: 'package.json', content: '{}' },
        { path: 'src/main.ts', content: 'main' },
        { path: 'src/utils/sum.ts', content: 'sum' },
      ]),
    );
    expect(entries.folders).toEqual([]);
  });

  it('只把沒有任何內容的資料夾記成資料夾', async () => {
    const disk = createFakeDisk({ 'src/main.ts': 'main' }, ['public', 'src/assets/icons']);
    const entries = await scanProjectEntries(disk);

    expect(entries.folders).toHaveLength(2);
    expect(entries.folders).toEqual(expect.arrayContaining(['public', 'src/assets/icons']));
  });

  it('略過 node_modules 與 .git，不往下讀', async () => {
    const disk = createFakeDisk({
      'package.json': '{}',
      'node_modules/vite/package.json': '{}',
      '.git/HEAD': 'ref',
    });
    const entries = await scanProjectEntries(disk);

    expect(entries).toEqual({ files: [{ path: 'package.json', content: '{}' }], folders: [] });
    expect(disk.readdir).not.toHaveBeenCalledWith('node_modules', expect.anything());
  });

  it('略過不是文字的檔案', async () => {
    const disk = createFakeDisk({ 'logo.png': new Uint8Array([0x89, 0x50, 0xff, 0xfe]), 'index.html': '<p>嗨</p>' });
    const entries = await scanProjectEntries(disk);

    expect(entries.files).toEqual([{ path: 'index.html', content: '<p>嗨</p>' }]);
  });

  it('讀取途中被刪掉的檔案直接略過', async () => {
    const disk = createFakeDisk({ 'a.js': 'a', 'b.js': 'b' });

    disk.readFile.mockImplementationOnce(() => Promise.reject(new Error('ENOENT')));

    const entries = await scanProjectEntries(disk);

    expect(entries.files).toHaveLength(1);
  });
});
