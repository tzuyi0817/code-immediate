import { buildProjectTree, type ProjectTreeNode } from '.';

function outline(nodes: readonly ProjectTreeNode[], depth = 0): string[] {
  return nodes.flatMap(node => [
    `${'  '.repeat(depth)}${node.name}${node.kind === 'folder' ? '/' : ''}`,
    ...outline(node.children, depth + 1),
  ]);
}

describe('buildProjectTree', () => {
  it('空專案不回傳任何節點', () => {
    expect(buildProjectTree({ files: [], folders: [] })).toEqual([]);
  });

  it('由檔案路徑推導資料夾，資料夾排在檔案之前，名稱依序排列', () => {
    const tree = buildProjectTree({
      files: [
        { path: 'package.json', content: '' },
        { path: 'index.html', content: '' },
        { path: 'src/main.ts', content: '' },
        { path: 'src/components/Foo.vue', content: '' },
        { path: 'src/App.vue', content: '' },
      ],
      folders: [],
    });

    expect(outline(tree)).toEqual([
      'src/',
      '  components/',
      '    Foo.vue',
      '  App.vue',
      '  main.ts',
      'index.html',
      'package.json',
    ]);
  });

  it('包含空資料夾與它們的上層資料夾', () => {
    const tree = buildProjectTree({
      files: [{ path: 'src/main.ts', content: '' }],
      folders: ['public', 'src/assets/images'],
    });

    expect(outline(tree)).toEqual(['public/', 'src/', '  assets/', '    images/', '  main.ts']);
  });

  it('每個節點都帶有完整路徑', () => {
    const [src] = buildProjectTree({ files: [{ path: 'src/components/Foo.vue', content: '' }], folders: [] });

    expect(src).toMatchObject({ path: 'src', kind: 'folder' });
    expect(src?.children[0]).toMatchObject({ path: 'src/components', kind: 'folder' });
    expect(src?.children[0]?.children[0]).toEqual({
      name: 'Foo.vue',
      path: 'src/components/Foo.vue',
      kind: 'file',
      children: [],
    });
  });
});
