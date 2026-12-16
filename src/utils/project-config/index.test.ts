import { readProjectLanguageConfig } from '.';
import type { ProjectFile } from '@/types/project';

function file(path: string, value: unknown): ProjectFile {
  return { path, content: typeof value === 'string' ? value : JSON.stringify(value) };
}

describe('readProjectLanguageConfig', () => {
  it('一併回傳 compilerOptions 與套件版本', () => {
    const files = [
      file('tsconfig.json', { compilerOptions: { strict: true } }),
      file('package.json', { dependencies: { react: '^19.2.0' } }),
    ];

    expect(readProjectLanguageConfig(files)).toEqual({
      compilerOptions: { strict: true },
      dependencies: { react: '^19.2.0' },
    });
  });

  it('忽略不在專案根目錄的設定檔', () => {
    const files = [
      file('packages/ui/tsconfig.json', { compilerOptions: { strict: true } }),
      file('packages/ui/package.json', { dependencies: { vue: '^3.5.0' } }),
    ];

    expect(readProjectLanguageConfig(files)).toEqual({ compilerOptions: {}, dependencies: {} });
  });

  it('合併 package.json 的 dependencies 與 devDependencies，捨棄版本不是字串的項目', () => {
    const files = [
      file('package.json', {
        dependencies: { 'solid-js': '^1', broken: 3, nested: { a: 1 } },
        devDependencies: { '@types/react': '^19.2.0', vite: '^8.4.2' },
      }),
    ];

    expect(readProjectLanguageConfig(files)?.dependencies).toEqual({
      'solid-js': '^1',
      '@types/react': '^19.2.0',
      vite: '^8.4.2',
    });
  });

  it.each([
    ['tsconfig.json 缺少 compilerOptions', [file('tsconfig.json', { include: ['src'] })]],
    ['compilerOptions 不是物件', [file('tsconfig.json', { compilerOptions: ['strict'] })]],
    ['package.json 沒有宣告任何依賴', [file('package.json', { name: 'demo' })]],
  ])('%s時，該部分視為空的設定', (_label, files) => {
    expect(readProjectLanguageConfig(files)).toEqual({ compilerOptions: {}, dependencies: {} });
  });

  it('沒有設定檔時視為空的設定', () => {
    expect(readProjectLanguageConfig([])).toEqual({ compilerOptions: {}, dependencies: {} });
  });

  it.each([
    ['tsconfig.json', '{ "compilerOptions": '],
    ['package.json', '{ "dependencies": '],
    ['tsconfig.json', '[]'],
    ['tsconfig.json', 'null'],
  ])('%s 存在但不是 JSON 物件（例如編輯到一半）時回傳 null', (path, content) => {
    expect(readProjectLanguageConfig([file(path, content)])).toBeNull();
  });

  describe('tsconfig.json 依 TypeScript 的慣例以 JSONC 解析', () => {
    it('有註解與尾逗號時仍讀得到 compilerOptions', () => {
      const tsconfig = [
        '{',
        '  // 這個專案用 React',
        '  "compilerOptions": {',
        '    /* 新的 JSX 轉換 */',
        '    "jsx": "react-jsx",',
        '    "strict": true,',
        '  },',
        '}',
      ].join('\n');

      expect(readProjectLanguageConfig([file('tsconfig.json', tsconfig)])?.compilerOptions).toEqual({
        jsx: 'react-jsx',
        strict: true,
      });
    });

    it('字串裡的 // 與 /* 不是註解', () => {
      const tsconfig =
        '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] }, "baseUrl": "https://example.com/a//b" } }';

      expect(readProjectLanguageConfig([file('tsconfig.json', tsconfig)])?.compilerOptions).toEqual({
        paths: { '@/*': ['./src/*'] },
        baseUrl: 'https://example.com/a//b',
      });
    });

    it('陣列的尾逗號與檔案開頭的 BOM 也接受', () => {
      const tsconfig = '\u{FEFF}{ "compilerOptions": { "lib": ["ESNext", "DOM",] } }';

      expect(readProjectLanguageConfig([file('tsconfig.json', tsconfig)])?.compilerOptions).toEqual({
        lib: ['ESNext', 'DOM'],
      });
    });

    it('截斷的內容即使解析得出部分設定，仍視為編輯到一半', () => {
      expect(
        readProjectLanguageConfig([file('tsconfig.json', '{ "compilerOptions": { "jsx": "react-jsx"')]),
      ).toBeNull();
    });

    it('package.json 仍是嚴格的 JSON：有註解時視為不合法', () => {
      expect(readProjectLanguageConfig([file('package.json', '{\n  // 依賴\n  "dependencies": {}\n}')])).toBeNull();
    });
  });
});
