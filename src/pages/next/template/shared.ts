import { devDependencies } from '../../../../package.json' with { type: 'json' };
import type { ProjectFile } from '@/types/project';

interface PackageJsonOptions {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

interface IndexHtmlOptions {
  /** 入口模組，相對於專案根目錄 */
  entry: string;
  /** `<body>` 內、入口 script 之前的內容 */
  body: string;
}

/** 框架套件一律裝當下的最新版；實際裝到的版本由安裝後產生的 lockfile 記錄 */
const LATEST = 'latest';

/** 樣板相依套件的版本 */
export const TEMPLATE_VERSIONS = {
  vite: devDependencies.vite,
  vue: LATEST,
  pluginVue: LATEST,
  react: LATEST,
  reactTypes: LATEST,
  pluginReact: LATEST,
  solid: '^1.9.10',
  pluginSolid: LATEST,
  rxjs: LATEST,
} as const;

export function createPackageJson({ dependencies: deps, devDependencies: devDeps }: PackageJsonOptions = {}) {
  const packageJson = {
    name: 'code-immediate-project',
    private: true,
    version: '0.0.0',
    type: 'module',
    scripts: {
      dev: 'vite',
      build: 'vite build',
    },
    ...(deps && { dependencies: deps }),
    devDependencies: { ...devDeps, vite: TEMPLATE_VERSIONS.vite },
  };

  return `${JSON.stringify(packageJson, null, 2)}\n`;
}

export function createIndexHtml({ entry, body }: IndexHtmlOptions) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Code Immediate</title>
  </head>
  <body>
    ${body}
    <script type="module" src="/${entry}"></script>
  </body>
</html>
`;
}

export function createTsConfig(compilerOptions: Record<string, unknown> = {}) {
  const tsConfig = {
    compilerOptions: {
      target: 'ESNext',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      lib: ['ESNext', 'DOM', 'DOM.Iterable'],
      strict: true,
      noEmit: true,
      isolatedModules: true,
      skipLibCheck: true,
      ...compilerOptions,
    },
    include: ['src'],
  };

  return `${JSON.stringify(tsConfig, null, 2)}\n`;
}

/** 讓 TypeScript 認得 Vite 的資源 import（`import './style.css'` 等） */
export const VITE_ENV_FILE: ProjectFile = {
  path: 'src/vite-env.d.ts',
  content: '/// <reference types="vite/client" />\n',
};

export const BASE_STYLE = `body {
  margin: 0;
  display: grid;
  min-height: 100vh;
  place-content: center;
  gap: 1rem;
  font-family: system-ui, sans-serif;
  text-align: center;
}
`;
