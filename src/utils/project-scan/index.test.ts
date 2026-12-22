import { createFakeDisk } from '@/test-utils/mocks/web-container';
import { isBuildOutputPath, isIgnoredPath, omitBuildOutput, scanProjectEntries } from '.';

describe('isIgnoredPath', () => {
  it.each(['node_modules', 'node_modules/vite/package.json', 'packages/app/node_modules/a.js', '.git/HEAD'])(
    '%s 不屬於專案內容',
    path => {
      expect(isIgnoredPath(path)).toBe(true);
    },
  );

  it.each(['package.json', 'src/main.ts', 'src/node_modules.ts', '.gitignore', '.code-immediate/notes.md'])(
    '%s 屬於專案內容',
    path => {
      expect(isIgnoredPath(path)).toBe(false);
    },
  );
});

describe('isBuildOutputPath', () => {
  it.each(['dist', 'dist/index.html', 'dist/assets/index-abc.js'])('%s 是建置輸出', path => {
    expect(isBuildOutputPath(path)).toBe(true);
  });

  it.each(['distance.ts', 'src/dist/a.ts', 'packages/app/dist/index.js'])('%s 不是建置輸出', path => {
    expect(isBuildOutputPath(path)).toBe(false);
  });
});

describe('omitBuildOutput', () => {
  it('去掉建置輸出裡的檔案與資料夾，其他保留且不改動原本的內容', () => {
    const entries = {
      files: [
        { path: 'dist/index.html', content: 'built' },
        { path: 'src/main.ts', content: 'main' },
      ],
      folders: ['dist', 'dist/assets', 'public'],
    };

    expect(omitBuildOutput(entries)).toEqual({
      files: [{ path: 'src/main.ts', content: 'main' }],
      folders: ['public'],
    });
    expect(entries.folders).toHaveLength(3);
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

  it('略過根目錄的建置輸出 dist，其他層的 dist 照常讀取', async () => {
    const disk = createFakeDisk({
      'package.json': '{}',
      'dist/index.html': 'built',
      'packages/app/dist/index.js': 'source',
    });
    const entries = await scanProjectEntries(disk);

    expect(entries.files).toHaveLength(2);
    expect(entries.files).toEqual(
      expect.arrayContaining([
        { path: 'package.json', content: '{}' },
        { path: 'packages/app/dist/index.js', content: 'source' },
      ]),
    );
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
