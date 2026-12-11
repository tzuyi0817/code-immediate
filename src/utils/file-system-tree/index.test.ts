import { toFileSystemTree } from '.';

describe('toFileSystemTree', () => {
  it('returns an empty tree for an empty project', () => {
    expect(toFileSystemTree([])).toEqual({});
  });

  it('nests files under the folders derived from their paths', () => {
    const tree = toFileSystemTree([
      { path: 'index.html', content: '<div></div>' },
      { path: 'src/main.ts', content: 'main' },
      { path: 'src/components/Foo.vue', content: 'foo' },
      { path: 'src/components/Bar.vue', content: 'bar' },
    ]);

    expect(tree).toEqual({
      'index.html': { file: { contents: '<div></div>' } },
      src: {
        directory: {
          'main.ts': { file: { contents: 'main' } },
          components: {
            directory: {
              'Foo.vue': { file: { contents: 'foo' } },
              'Bar.vue': { file: { contents: 'bar' } },
            },
          },
        },
      },
    });
  });

  it('includes empty folders', () => {
    const tree = toFileSystemTree([{ path: 'src/main.ts', content: '' }], ['public', 'src/assets/images']);

    expect(tree).toEqual({
      public: { directory: {} },
      src: {
        directory: {
          'main.ts': { file: { contents: '' } },
          assets: { directory: { images: { directory: {} } } },
        },
      },
    });
  });
});
