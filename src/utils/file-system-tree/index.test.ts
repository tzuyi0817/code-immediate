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

  it('瀏覽器沒有 Map.groupBy（Chrome／Edge 116 以前）時也能產生', () => {
    vi.spyOn(Map, 'groupBy').mockImplementation(() => {
      throw new TypeError('Map.groupBy is not a function');
    });

    try {
      expect(toFileSystemTree([{ path: 'src/main.ts', content: 'main' }], ['public'])).toEqual({
        src: { directory: { 'main.ts': { file: { contents: 'main' } } } },
        public: { directory: {} },
      });
    } finally {
      vi.restoreAllMocks();
    }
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
