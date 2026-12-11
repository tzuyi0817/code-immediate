import { isValidPath } from '@/utils/project-path';
import { createTemplateEntries, DEFAULT_PROJECT_TEMPLATE, PROJECT_TEMPLATES, type ProjectTemplate } from '.';
import type { ProjectFile } from '@/types/project';

const TEMPLATE_NAMES = Object.keys(PROJECT_TEMPLATES) as ProjectTemplate[];
const RELATIVE_IMPORT_PATTERN = /(?:from|import)\s+'(\.{1,2}\/[^']+)'/g;
const RESOLVE_EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx'];

function findFile(files: readonly ProjectFile[], path: string) {
  return files.find(file => file.path === path);
}

/** 以 Vite 的解析順序找出相對 import 指到的檔案 */
function resolveImport(files: readonly ProjectFile[], importer: string, specifier: string) {
  const base = new URL(specifier, `file:///${importer}`).pathname.slice(1);

  return RESOLVE_EXTENSIONS.map(extension => findFile(files, `${base}${extension}`)).find(Boolean);
}

function listRelativeImports(files: readonly ProjectFile[]) {
  return files.flatMap(file =>
    [...file.content.matchAll(RELATIVE_IMPORT_PATTERN)].map(([, specifier = '']) => ({
      importer: file.path,
      specifier,
    })),
  );
}

describe('project templates', () => {
  it('offers ES6, Vue, React, SolidJs and RxJS, with ES6 as the default', () => {
    expect(TEMPLATE_NAMES).toEqual(['ES6', 'Vue', 'React', 'SolidJs', 'RxJS']);
    expect(DEFAULT_PROJECT_TEMPLATE).toBe('ES6');
  });

  describe.each(TEMPLATE_NAMES)('%s', name => {
    const { files, folders } = createTemplateEntries(name);

    it('contains only valid, unique paths and no empty folders', () => {
      const paths = files.map(file => file.path);

      expect(paths.every(isValidPath)).toBe(true);
      expect(new Set(paths).size).toBe(paths.length);
      expect(folders).toEqual([]);
    });

    it('is a Vite project started by the dev script', () => {
      const packageJson = JSON.parse(findFile(files, 'package.json')?.content ?? '{}');

      expect(packageJson.scripts.dev).toBe('vite');
      expect(packageJson.devDependencies.vite).toBeTruthy();
    });

    it('does not ship a lockfile', () => {
      expect(findFile(files, 'pnpm-lock.yaml')).toBeUndefined();
    });

    it('loads an existing entry module from index.html', () => {
      const html = findFile(files, 'index.html')?.content ?? '';
      const entry = /<script type="module" src="\/([^"]+)">/.exec(html)?.[1] ?? '';

      expect(findFile(files, entry)).toBeDefined();
    });

    it('has at least one relative import between source files, all of which resolve', () => {
      const imports = listRelativeImports(files);
      const unresolved = imports.filter(({ importer, specifier }) => !resolveImport(files, importer, specifier));

      expect(imports.some(({ specifier }) => !specifier.endsWith('.css'))).toBe(true);
      expect(unresolved).toEqual([]);
    });
  });

  it('declares the plugin each framework template configures', () => {
    const pluginOf = (name: ProjectTemplate, plugin: string) => {
      const { files } = createTemplateEntries(name);
      const packageJson = JSON.parse(findFile(files, 'package.json')?.content ?? '{}');

      return findFile(files, 'vite.config.ts')?.content.includes(`'${plugin}'`) && packageJson.devDependencies[plugin];
    };

    expect(pluginOf('Vue', '@vitejs/plugin-vue')).toBeTruthy();
    expect(pluginOf('React', '@vitejs/plugin-react')).toBeTruthy();
    expect(pluginOf('SolidJs', 'vite-plugin-solid')).toBeTruthy();
  });

  it('returns fresh copies so projects never share file objects', () => {
    const first = createTemplateEntries('Vue');
    const second = createTemplateEntries('Vue');

    expect(first.files).toEqual(second.files);
    expect(first.files[0]).not.toBe(second.files[0]);
  });
});
