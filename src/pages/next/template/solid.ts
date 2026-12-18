import {
  BASE_STYLE,
  createIndexHtml,
  createPackageJson,
  createTsConfig,
  TEMPLATE_VERSIONS,
  VITE_ENV_FILE,
} from './shared';
import type { ProjectFile } from '@/types/project';

const VITE_CONFIG = `import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  plugins: [solid()],
});
`;

const MAIN_TSX = `import { render } from 'solid-js/web';
import { App } from './App';
import './style.css';

const root = document.querySelector('#root');

if (root) render(() => <App />, root);
`;

const APP_TSX = `import { createSignal } from 'solid-js';
import { Timer } from './components/Timer';

export function App() {
  const [message, setMessage] = createSignal('Hello SolidJs!');

  return (
    <>
      <h1>{message()}</h1>
      <input
        type="text"
        aria-label="Message"
        value={message()}
        onInput={event => setMessage(event.currentTarget.value)}
      />
      <Timer />
    </>
  );
}
`;

const TIMER_TSX = `import { createSignal, onCleanup } from 'solid-js';

export function Timer() {
  const [count, setCount] = createSignal(0);
  const timer = setInterval(() => setCount(count() + 1), 1000);

  onCleanup(() => clearInterval(timer));

  return <p class="count">{count()}</p>;
}
`;

const STYLE = `${BASE_STYLE}
.count {
  font-size: 18px;
  font-weight: bold;
}
`;

export const SOLID_TEMPLATE: readonly ProjectFile[] = [
  {
    path: 'package.json',
    content: createPackageJson({
      dependencies: { 'solid-js': TEMPLATE_VERSIONS.solid },
      devDependencies: { 'vite-plugin-solid': TEMPLATE_VERSIONS.pluginSolid },
    }),
  },
  { path: 'index.html', content: createIndexHtml({ entry: 'src/main.tsx', body: '<div id="root"></div>' }) },
  { path: 'vite.config.ts', content: VITE_CONFIG },
  { path: 'tsconfig.json', content: createTsConfig({ jsx: 'preserve', jsxImportSource: 'solid-js' }) },
  { path: 'src/main.tsx', content: MAIN_TSX },
  { path: 'src/App.tsx', content: APP_TSX },
  { path: 'src/components/Timer.tsx', content: TIMER_TSX },
  { path: 'src/style.css', content: STYLE },
  VITE_ENV_FILE,
];
