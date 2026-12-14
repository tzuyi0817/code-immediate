import { readCompilerOptions, readDependencyVersions } from '.';
import type { ProjectFile } from '@/types/project';

function file(path: string, value: unknown): ProjectFile {
  return { path, content: typeof value === 'string' ? value : JSON.stringify(value) };
}

describe('readCompilerOptions', () => {
  it('回傳根目錄 tsconfig.json 的 compilerOptions', () => {
    const files = [file('tsconfig.json', { compilerOptions: { jsx: 'react-jsx', strict: true }, include: ['src'] })];

    expect(readCompilerOptions(files)).toEqual({ jsx: 'react-jsx', strict: true });
  });

  it('忽略不在專案根目錄的 tsconfig.json', () => {
    expect(readCompilerOptions([file('packages/ui/tsconfig.json', { compilerOptions: { strict: true } })])).toEqual({});
  });

  it.each([
    ['沒有 tsconfig.json', []],
    ['檔案不是合法的 JSON', [file('tsconfig.json', '{ "compilerOptions": ')]],
    ['缺少 compilerOptions', [file('tsconfig.json', { include: ['src'] })]],
    ['compilerOptions 不是物件', [file('tsconfig.json', { compilerOptions: ['strict'] })]],
    ['檔案內容不是物件', [file('tsconfig.json', 'null')]],
  ])('%s時不回傳任何選項', (_label, files) => {
    expect(readCompilerOptions(files)).toEqual({});
  });
});

describe('readDependencyVersions', () => {
  it('合併根目錄 package.json 的 dependencies 與 devDependencies', () => {
    const files = [
      file('package.json', {
        dependencies: { 'solid-js': '^1', rxjs: '7.8.1' },
        devDependencies: { '@types/react': '^19.2.0', vite: '^8.4.2' },
      }),
    ];

    expect(readDependencyVersions(files)).toEqual({
      'solid-js': '^1',
      rxjs: '7.8.1',
      '@types/react': '^19.2.0',
      vite: '^8.4.2',
    });
  });

  it('捨棄版本不是字串的項目', () => {
    const files = [file('package.json', { dependencies: { vue: 'latest', broken: 3, nested: { a: 1 } } })];

    expect(readDependencyVersions(files)).toEqual({ vue: 'latest' });
  });

  it.each([
    ['沒有 package.json', []],
    ['檔案不是合法的 JSON', [file('package.json', 'not json')]],
    ['沒有宣告任何依賴', [file('package.json', { name: 'demo' })]],
  ])('%s時不回傳任何版本', (_label, files) => {
    expect(readDependencyVersions(files)).toEqual({});
  });
});
