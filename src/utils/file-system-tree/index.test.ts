import { toFileSystemTree } from '.';

describe('toFileSystemTree', () => {
  it('空專案回傳空的樹', () => {
    expect(toFileSystemTree([])).toEqual({});
  });

  it('把檔案巢狀放在由路徑推導出的資料夾之下', () => {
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

  it('包含空資料夾', () => {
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
