import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { visualizer } from 'rollup-plugin-visualizer';
import { defineConfig, type Connect, type Plugin } from 'vite';
import { createHtmlPlugin } from 'vite-plugin-html';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

const COEP_HEADER = 'Cross-Origin-Embedder-Policy';
const COEP_VALUE = 'credentialless';
const WORKER_DESTINATIONS = new Set(['worker', 'sharedworker']);
const treeshake = { manualPureFunctions: ['console.log'] };

/**
 * WebContainer 需要 cross-origin isolation（SharedArrayBuffer）。
 * 只對 /next 的文件送出 COOP / COEP，舊路由維持原樣；正式環境的對應設定在 vercel.json。
 *
 * 隔離的頁面建立 worker 時，worker 腳本的回應本身也要帶 COEP，否則瀏覽器會以
 * ERR_BLOCKED_BY_RESPONSE 擋下。
 * 這個 header 只在回應被當成 worker 腳本時才有作用，對舊路由沒有影響。
 */
function crossOriginIsolation(): Plugin {
  const isolate: Connect.NextHandleFunction = (req, res, next) => {
    if (/^\/next(?:[/?]|$)/.test(req.originalUrl ?? req.url ?? '')) {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader(COEP_HEADER, COEP_VALUE);
    }

    if (WORKER_DESTINATIONS.has(String(req.headers['sec-fetch-dest']))) {
      res.setHeader(COEP_HEADER, COEP_VALUE);
    }

    next();
  };

  return {
    name: 'cross-origin-isolation',
    configureServer: server => void server.middlewares.use(isolate),
    configurePreviewServer: server => void server.middlewares.use(isolate),
  };
}

export default defineConfig({
  base: './',
  plugins: [
    vue(),
    tailwindcss(),
    crossOriginIsolation(),
    nodePolyfills({
      globals: {
        Buffer: true,
        global: true,
        process: true,
      },
      protocolImports: true,
    }),
    createHtmlPlugin({
      minify: true,
      inject: {
        ejsOptions: {
          views: ['./.ejs/'],
        },
      },
    }),
    visualizer({ gzipSize: true, open: true }),
  ],
  server: {
    port: 8080,
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('src', import.meta.url)),
      /**
       * @vue/language-service 的 htmlFormatter 直接 require vscode-html-languageservice 的 UMD 產物，
       * 繞過套件的 module field。UMD wrapper 在模組求值當下就會讀取裸 require，
       * 於 worker（瀏覽器）環境會拋 `require is not defined`。
       * 同套件的 ESM 產物 API 完全相同，改指向它即可。
       */
      'vscode-html-languageservice/lib/umd': 'vscode-html-languageservice/lib/esm',
    },
  },
  worker: {
    rolldownOptions: { treeshake },
  },
  build: {
    rolldownOptions: {
      treeshake,
      output: {
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name].[hash].[ext]',
        entryFileNames: 'entries/[name].[hash].js',
        codeSplitting: {
          groups: [
            {
              name: 'core',
              test: /node_modules[\\/](vue|pinia)/,
              priority: 20,
            },
            {
              name: 'vender',
              test: /node_modules[\\/](axios|file-saver|loadjs|jszip|onigasm|monaco-textmate|monaco-editor-textmate|@fortawesome)/,
              priority: 15,
            },
            {
              name: 'monaco-editor',
              test: /node_modules[\\/]monaco-editor/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
