import { buildProjectTree, type ProjectTreeNode } from '.';

function outline(nodes: readonly ProjectTreeNode[], depth = 0): string[] {
  return nodes.flatMap(node => [
    `${'  '.repeat(depth)}${node.name}${node.kind === 'folder' ? '/' : ''}`,
    ...outline(node.children, depth + 1),
  ]);
}

describe('buildProjectTree', () => {
  it('returns no nodes for an empty project', () => {
    expect(buildProjectTree({ files: [], folders: [] })).toEqual([]);
  });

  it('derives folders from file paths, with folders before files and names in order', () => {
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

  it('includes empty folders and their ancestors', () => {
    const tree = buildProjectTree({
      files: [{ path: 'src/main.ts', content: '' }],
      folders: ['public', 'src/assets/images'],
    });

    expect(outline(tree)).toEqual(['public/', 'src/', '  assets/', '    images/', '  main.ts']);
  });

  it('gives every node its full path', () => {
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
