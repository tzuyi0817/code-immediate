import { BASE_STYLE, createIndexHtml, createPackageJson } from './shared';
import type { ProjectFile } from '@/types/project';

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

/** 不帶框架的純 JavaScript 專案；刻意包含一個相對路徑 import（main.js → counter.js） */
export const ES6_TEMPLATE: readonly ProjectFile[] = [
  { path: 'package.json', content: createPackageJson() },
  { path: 'index.html', content: createIndexHtml({ entry: 'src/main.js', body: '<div id="app"></div>' }) },
  { path: 'src/main.js', content: MAIN_JS },
  { path: 'src/counter.js', content: COUNTER_JS },
  { path: 'src/style.css', content: BASE_STYLE },
];
