import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      globals: true,
      environment: 'jsdom',
      env: {
        VITE_API_URL: 'http://localhost:3000',
        VITE_CDN_API_URL: 'http://localhost:3000/libraries',
      },
      pool: 'threads',
      include: ['src/**/*.test.ts'],
      setupFiles: ['./vitest.setup.ts'],
      alias: [
        {
          find: /^monaco-editor$/,
          replacement: `${__dirname}/node_modules/monaco-editor/esm/vs/editor/editor.api`,
        },
      ],
      coverage: {
        provider: 'v8',
        include: ['src/**/*.ts', 'src/**/*.vue'],
        exclude: [
          'src/main.ts',
          'src/App.vue',
          'src/mocks/browser.ts',
          'src/*.d.ts',
          'src/types/*',
          'src/plugins/*',
          'src/**/*.test.ts',
          'src/test-utils/**',
        ],
      },
    },
  }),
);
