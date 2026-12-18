import {
  BASE_STYLE,
  createIndexHtml,
  createPackageJson,
  createTsConfig,
  TEMPLATE_VERSIONS,
  VITE_ENV_FILE,
} from './shared';
import type { ProjectFile } from '@/types/project';

const BODY = `<header>
      <h1>RxJS Playground</h1>
      <p id="position">Click anywhere</p>
    </header>`;

const MAIN_TS = `import { clickPositions } from './clicks';
import './style.css';

const output = document.querySelector('#position');

clickPositions(document).subscribe(({ x, y }) => {
  if (output) output.textContent = \`x: \${x}, y: \${y}\`;
});
`;

const CLICKS_TS = `import { fromEvent, type Observable } from 'rxjs';
import { filter, map } from 'rxjs/operators';

export interface Position {
  x: number;
  y: number;
}

/** 每兩次點擊發出一次座標 */
export function clickPositions(target: Document): Observable<Position> {
  return fromEvent<MouseEvent>(target, 'click').pipe(
    filter((_, index) => index % 2 === 0),
    map(event => ({ x: event.x, y: event.y })),
  );
}
`;

const STYLE = `${BASE_STYLE}
:root {
  --bg-color: #d81b60;
  --font-base: aliceblue;
}

body {
  background-color: var(--bg-color);
  color: var(--font-base);
}
`;

export const RXJS_TEMPLATE: readonly ProjectFile[] = [
  { path: 'package.json', content: createPackageJson({ dependencies: { rxjs: TEMPLATE_VERSIONS.rxjs } }) },
  { path: 'index.html', content: createIndexHtml({ entry: 'src/main.ts', body: BODY }) },
  { path: 'tsconfig.json', content: createTsConfig() },
  { path: 'src/main.ts', content: MAIN_TS },
  { path: 'src/clicks.ts', content: CLICKS_TS },
  { path: 'src/style.css', content: STYLE },
  VITE_ENV_FILE,
];
