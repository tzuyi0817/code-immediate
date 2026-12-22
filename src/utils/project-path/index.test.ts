import {
  EXCLUDED_DIRECTORIES,
  getAncestors,
  getBaseName,
  getDirName,
  getExtension,
  isInside,
  isValidPath,
  normalizePath,
} from '.';

describe('normalizePath', () => {
  it.each([
    ['src/main.ts', 'src/main.ts'],
    ['  src/main.ts  ', 'src/main.ts'],
    ['/src/main.ts', 'src/main.ts'],
    ['./src/main.ts', 'src/main.ts'],
    ['src//components///Foo.vue', 'src/components/Foo.vue'],
    ['src/components/', 'src/components'],
    [String.raw`src\components\Foo.vue`, 'src/components/Foo.vue'],
    ['', ''],
    ['/', ''],
  ])('把 %j 正規化為 %j', (input, expected) => {
    expect(normalizePath(input)).toBe(expected);
  });
});

describe('isValidPath', () => {
  it.each(['index.html', 'src/main.ts', 'src/components/Foo.vue', '.gitignore', 'src/my file.ts', 'a.b.c.ts'])(
    '接受 %j',
    path => {
      expect(isValidPath(path)).toBe(true);
    },
  );

  it.each([
    ['空路徑', ''],
    ['上層目錄區段', 'src/../main.ts'],
    ['目前目錄區段', 'src/./main.ts'],
    ['開頭的斜線', '/src/main.ts'],
    ['結尾的斜線', 'src/'],
    ['空區段', 'src//main.ts'],
    ['保留字元', 'src/ma:in.ts'],
    ['萬用字元', 'src/*.ts'],
    ['控制字元', 'src/ma\nin.ts'],
    ['根目錄的 node_modules', 'node_modules/vue/index.js'],
    ['巢狀的 node_modules', 'src/node_modules'],
    ['根目錄的 .git', '.git/info/exclude'],
    ['巢狀的 .git', 'packages/app/.git'],
    ['前後有空白的區段', 'src/ main.ts'],
  ])('拒絕%s', (_label, path) => {
    expect(isValidPath(path)).toBe(false);
  });

  it.each(EXCLUDED_DIRECTORIES)('同步略過的 %s 不能出現在路徑裡：掃描看不到，建立了也會被當成刪除', name => {
    expect(isValidPath(name)).toBe(false);
    expect(isValidPath(`src/${name}/a.ts`)).toBe(false);
  });
});

describe('路徑的組成', () => {
  it('回傳路徑的目錄', () => {
    expect(getDirName('src/components/Foo.vue')).toBe('src/components');
    expect(getDirName('index.html')).toBe('');
  });

  it('回傳路徑的最後一段', () => {
    expect(getBaseName('src/components/Foo.vue')).toBe('Foo.vue');
    expect(getBaseName('index.html')).toBe('index.html');
  });

  it('回傳不含點的小寫副檔名', () => {
    expect(getExtension('src/App.VUE')).toBe('vue');
    expect(getExtension('src/types.d.ts')).toBe('ts');
    expect(getExtension('.gitignore')).toBe('');
    expect(getExtension('Dockerfile')).toBe('');
    expect(getExtension('src.v2/readme')).toBe('');
  });

  it('由最外層開始列出每個上層資料夾', () => {
    expect(getAncestors('src/components/Foo.vue')).toEqual(['src', 'src/components']);
    expect(getAncestors('index.html')).toEqual([]);
  });
});

describe('isInside', () => {
  it('只有在資料夾底下的路徑才為 true', () => {
    expect(isInside('src/main.ts', 'src')).toBe(true);
    expect(isInside('src/a/b.ts', 'src')).toBe(true);
    expect(isInside('src', 'src')).toBe(false);
    expect(isInside('src-old/main.ts', 'src')).toBe(false);
  });
});
