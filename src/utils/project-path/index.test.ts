import { getAncestors, getBaseName, getDirName, getExtension, isInside, isValidPath, normalizePath } from '.';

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
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalizePath(input)).toBe(expected);
  });
});

describe('isValidPath', () => {
  it.each(['index.html', 'src/main.ts', 'src/components/Foo.vue', '.gitignore', 'src/my file.ts', 'a.b.c.ts'])(
    'accepts %j',
    path => {
      expect(isValidPath(path)).toBe(true);
    },
  );

  it.each([
    ['empty path', ''],
    ['parent segment', 'src/../main.ts'],
    ['current segment', 'src/./main.ts'],
    ['leading slash', '/src/main.ts'],
    ['trailing slash', 'src/'],
    ['empty segment', 'src//main.ts'],
    ['reserved character', 'src/ma:in.ts'],
    ['wildcard', 'src/*.ts'],
    ['control character', 'src/ma\nin.ts'],
    ['node_modules at root', 'node_modules/vue/index.js'],
    ['nested node_modules', 'src/node_modules'],
    ['segment with surrounding space', 'src/ main.ts'],
  ])('rejects %s', (_label, path) => {
    expect(isValidPath(path)).toBe(false);
  });
});

describe('path parts', () => {
  it('returns the directory of a path', () => {
    expect(getDirName('src/components/Foo.vue')).toBe('src/components');
    expect(getDirName('index.html')).toBe('');
  });

  it('returns the last segment of a path', () => {
    expect(getBaseName('src/components/Foo.vue')).toBe('Foo.vue');
    expect(getBaseName('index.html')).toBe('index.html');
  });

  it('returns the lowercase extension without the dot', () => {
    expect(getExtension('src/App.VUE')).toBe('vue');
    expect(getExtension('src/types.d.ts')).toBe('ts');
    expect(getExtension('.gitignore')).toBe('');
    expect(getExtension('Dockerfile')).toBe('');
    expect(getExtension('src.v2/readme')).toBe('');
  });

  it('lists every ancestor folder from the outermost', () => {
    expect(getAncestors('src/components/Foo.vue')).toEqual(['src', 'src/components']);
    expect(getAncestors('index.html')).toEqual([]);
  });
});

describe('isInside', () => {
  it('is true only for paths below the folder', () => {
    expect(isInside('src/main.ts', 'src')).toBe(true);
    expect(isInside('src/a/b.ts', 'src')).toBe(true);
    expect(isInside('src', 'src')).toBe(false);
    expect(isInside('src-old/main.ts', 'src')).toBe(false);
  });
});
