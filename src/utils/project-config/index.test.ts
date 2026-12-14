import { readCompilerOptions, readDependencyVersions } from '.';
import type { ProjectFile } from '@/types/project';

function file(path: string, value: unknown): ProjectFile {
  return { path, content: typeof value === 'string' ? value : JSON.stringify(value) };
}

describe('readCompilerOptions', () => {
  it('returns the compilerOptions of the root tsconfig.json', () => {
    const files = [file('tsconfig.json', { compilerOptions: { jsx: 'react-jsx', strict: true }, include: ['src'] })];

    expect(readCompilerOptions(files)).toEqual({ jsx: 'react-jsx', strict: true });
  });

  it('ignores a tsconfig.json that is not at the project root', () => {
    expect(readCompilerOptions([file('packages/ui/tsconfig.json', { compilerOptions: { strict: true } })])).toEqual({});
  });

  it.each([
    ['there is no tsconfig.json', []],
    ['the file is not valid JSON', [file('tsconfig.json', '{ "compilerOptions": ')]],
    ['compilerOptions is missing', [file('tsconfig.json', { include: ['src'] })]],
    ['compilerOptions is not an object', [file('tsconfig.json', { compilerOptions: ['strict'] })]],
    ['the file is not an object', [file('tsconfig.json', 'null')]],
  ])('returns no options when %s', (_label, files) => {
    expect(readCompilerOptions(files)).toEqual({});
  });
});

describe('readDependencyVersions', () => {
  it('merges dependencies and devDependencies of the root package.json', () => {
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

  it('drops entries whose version is not a string', () => {
    const files = [file('package.json', { dependencies: { vue: 'latest', broken: 3, nested: { a: 1 } } })];

    expect(readDependencyVersions(files)).toEqual({ vue: 'latest' });
  });

  it.each([
    ['there is no package.json', []],
    ['the file is not valid JSON', [file('package.json', 'not json')]],
    ['no dependencies are declared', [file('package.json', { name: 'demo' })]],
  ])('returns no versions when %s', (_label, files) => {
    expect(readDependencyVersions(files)).toEqual({});
  });
});
