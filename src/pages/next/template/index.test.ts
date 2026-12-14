import { isValidPath } from '@/utils/project-path';
import {
  createTemplateEntries,
  DEFAULT_PROJECT_TEMPLATE,
  findUnchangedTemplate,
  PROJECT_TEMPLATES,
  type ProjectTemplate,
} from '.';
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

describe('專案樣板', () => {
  it('提供 ES6、Vue、React、SolidJs 與 RxJS，預設為 ES6', () => {
    expect(TEMPLATE_NAMES).toEqual(['ES6', 'Vue', 'React', 'SolidJs', 'RxJS']);
    expect(DEFAULT_PROJECT_TEMPLATE).toBe('ES6');
  });

  describe.each(TEMPLATE_NAMES)('%s', name => {
    const { files, folders } = createTemplateEntries(name);

    it('只包含合法且不重複的路徑，沒有空資料夾', () => {
      const paths = files.map(file => file.path);

      expect(paths.every(isValidPath)).toBe(true);
      expect(new Set(paths).size).toBe(paths.length);
      expect(folders).toEqual([]);
    });

    it('是由 dev script 啟動的 Vite 專案', () => {
      const packageJson = JSON.parse(findFile(files, 'package.json')?.content ?? '{}');

      expect(packageJson.scripts.dev).toBe('vite');
      expect(packageJson.devDependencies.vite).toBeTruthy();
    });

    it('不附帶 lockfile', () => {
      expect(findFile(files, 'pnpm-lock.yaml')).toBeUndefined();
    });

    it('index.html 載入的進入點模組確實存在', () => {
      const html = findFile(files, 'index.html')?.content ?? '';
      const entry = /<script type="module" src="\/([^"]+)">/.exec(html)?.[1] ?? '';

      expect(findFile(files, entry)).toBeDefined();
    });

    it('原始檔之間至少有一個相對 import，且全部解析得到', () => {
      const imports = listRelativeImports(files);
      const unresolved = imports.filter(({ importer, specifier }) => !resolveImport(files, importer, specifier));

      expect(imports.some(({ specifier }) => !specifier.endsWith('.css'))).toBe(true);
      expect(unresolved).toEqual([]);
    });
  });

  it('各框架樣板設定的 plugin 都有宣告為依賴', () => {
    const pluginOf = (name: ProjectTemplate, plugin: string) => {
      const { files } = createTemplateEntries(name);
      const packageJson = JSON.parse(findFile(files, 'package.json')?.content ?? '{}');

      return findFile(files, 'vite.config.ts')?.content.includes(`'${plugin}'`) && packageJson.devDependencies[plugin];
    };

    expect(pluginOf('Vue', '@vitejs/plugin-vue')).toBeTruthy();
    expect(pluginOf('React', '@vitejs/plugin-react')).toBeTruthy();
    expect(pluginOf('SolidJs', 'vite-plugin-solid')).toBeTruthy();
  });

  it('每次回傳新的副本，專案之間不共用檔案物件', () => {
    const first = createTemplateEntries('Vue');
    const second = createTemplateEntries('Vue');

    expect(first.files).toEqual(second.files);
    expect(first.files[0]).not.toBe(second.files[0]);
  });

  describe('findUnchangedTemplate', () => {
    it.each(TEMPLATE_NAMES)('內容與 %s 樣板原樣相同時回傳它的名稱', name => {
      expect(findUnchangedTemplate(createTemplateEntries(name))).toBe(name);
    });

    it('檔案順序不同仍視為相同', () => {
      const { files } = createTemplateEntries('Vue');

      expect(findUnchangedTemplate({ files: files.toReversed(), folders: [] })).toBe('Vue');
    });

    it('略過指定的路徑（例如安裝後才出現的 lockfile）', () => {
      const { files } = createTemplateEntries('React');
      const entries = { files: [...files, { path: 'pnpm-lock.yaml', content: 'lock' }], folders: [] };

      expect(findUnchangedTemplate(entries)).toBeNull();
      expect(findUnchangedTemplate(entries, ['pnpm-lock.yaml'])).toBe('React');
    });

    it.each([
      [
        '改了檔案內容',
        (files: readonly ProjectFile[]) => ({
          files: files.map(file => ({ ...file, content: `${file.content} ` })),
          folders: [],
        }),
      ],
      [
        '多了檔案',
        (files: readonly ProjectFile[]) => ({ files: [...files, { path: 'extra.js', content: '' }], folders: [] }),
      ],
      ['少了檔案', (files: readonly ProjectFile[]) => ({ files: files.slice(1), folders: [] })],
      ['多了空資料夾', (files: readonly ProjectFile[]) => ({ files, folders: ['empty'] })],
    ])('%s時回傳 null', (_label, change) => {
      expect(findUnchangedTemplate(change(createTemplateEntries('ES6').files))).toBeNull();
    });

    it('空專案回傳 null', () => {
      expect(findUnchangedTemplate({ files: [], folders: [] })).toBeNull();
    });
  });
});
