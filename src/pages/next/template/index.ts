import { devDependencies } from '../../../../package.json' with { type: 'json' };
import type { FileSystemTree } from '@webcontainer/api';

const PACKAGE_JSON = {
  name: 'code-immediate-project',
  private: true,
  version: '0.0.0',
  type: 'module',
  scripts: {
    dev: 'vite',
    build: 'vite build',
  },
  devDependencies: {
    vite: devDependencies.vite,
  },
};

const INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Code Immediate</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
`;

const MAIN_JS = `import { createCounter } from './counter.js';
import './style.css';

const app = document.querySelector('#app');

app.innerHTML = '<h1>Hello WebContainer</h1><button id="counter" type="button"></button>';

createCounter(document.querySelector('#counter'));
`;

const COUNTER_JS = `export function createCounter(element) {
  let count = 0;

  function render() {
    element.textContent = \`count is \${count}\`;
  }

  element.addEventListener('click', () => {
    count += 1;
    render();
  });

  render();
}
`;

const STYLE_CSS = `body {
  margin: 0;
  display: grid;
  min-height: 100vh;
  place-content: center;
  gap: 1rem;
  font-family: system-ui, sans-serif;
  text-align: center;
}
`;

/**
 * 第一期原型用的最小 Vite 專案，寫死在前端。
 * 刻意包含一個相對路徑 import（main.js → counter.js）：這是整個改版的首要情境。
 * 不附 lockfile，讓 pnpm 在 WebContainer 內自行產生，藉此驗證 lockfile 能正常寫出。
 */
export const MINIMAL_VITE_PROJECT: FileSystemTree = {
  'package.json': { file: { contents: `${JSON.stringify(PACKAGE_JSON, null, 2)}\n` } },
  'index.html': { file: { contents: INDEX_HTML } },
  src: {
    directory: {
      'main.js': { file: { contents: MAIN_JS } },
      'counter.js': { file: { contents: COUNTER_JS } },
      'style.css': { file: { contents: STYLE_CSS } },
    },
  },
};
