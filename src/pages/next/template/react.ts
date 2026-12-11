import {
  BASE_STYLE,
  createIndexHtml,
  createPackageJson,
  createTsConfig,
  TEMPLATE_VERSIONS,
  VITE_ENV_FILE,
} from './shared';
import type { ProjectFile } from '@/types/project';

const VITE_CONFIG = `import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
});
`;

const MAIN_TSX = `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './style.css';

const root = document.querySelector('#root');

if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
`;

const APP_TSX = `import { useState } from 'react';
import { MessageInput } from './components/MessageInput';

export function App() {
  const [message, setMessage] = useState('Hello React!');

  return (
    <>
      <h1>{message}</h1>
      <MessageInput
        value={message}
        onChange={setMessage}
      />
    </>
  );
}
`;

const MESSAGE_INPUT_TSX = `interface MessageInputProps {
  value: string;
  onChange: (value: string) => void;
}

export function MessageInput({ value, onChange }: MessageInputProps) {
  return (
    <input
      type="text"
      aria-label="Message"
      value={value}
      onChange={event => onChange(event.target.value)}
    />
  );
}
`;

export const REACT_TEMPLATE: readonly ProjectFile[] = [
  {
    path: 'package.json',
    content: createPackageJson({
      dependencies: { react: TEMPLATE_VERSIONS.react, 'react-dom': TEMPLATE_VERSIONS.react },
      devDependencies: {
        '@types/react': TEMPLATE_VERSIONS.reactTypes,
        '@types/react-dom': TEMPLATE_VERSIONS.reactTypes,
        '@vitejs/plugin-react': TEMPLATE_VERSIONS.pluginReact,
      },
    }),
  },
  { path: 'index.html', content: createIndexHtml({ entry: 'src/main.tsx', body: '<div id="root"></div>' }) },
  { path: 'vite.config.ts', content: VITE_CONFIG },
  { path: 'tsconfig.json', content: createTsConfig({ jsx: 'react-jsx' }) },
  { path: 'src/main.tsx', content: MAIN_TSX },
  { path: 'src/App.tsx', content: APP_TSX },
  { path: 'src/components/MessageInput.tsx', content: MESSAGE_INPUT_TSX },
  { path: 'src/style.css', content: BASE_STYLE },
  VITE_ENV_FILE,
];
