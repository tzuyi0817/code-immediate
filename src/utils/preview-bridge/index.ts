import { toFileSystemTree } from '@/utils/file-system-tree';
import { PLATFORM_DIRECTORY } from '@/utils/project-scan';
import clientScript from './client.js?raw';
import type { FileSystemTree } from '@webcontainer/api';

/** 橋接腳本接管的 console 層級；client.js 不能 import，裡面的 LEVELS 是另外寫的，由測試逐一對照 */
export const PREVIEW_BRIDGE_LEVELS = ['log', 'info', 'warn', 'error', 'debug'] as const;

/** 橋接訊息的種類：console 的層級；未捕捉的錯誤算 error */
export type PreviewBridgeMessageType = (typeof PREVIEW_BRIDGE_LEVELS)[number];

/** 預覽頁以 postMessage 傳回主站的訊息 */
export interface PreviewBridgeMessage {
  source: typeof PREVIEW_BRIDGE_SOURCE;
  type: PreviewBridgeMessageType;
  /** console 的各個參數轉成文字後以空白相連 */
  message: string;
}

/** 橋接訊息的識別字串，用來和預覽頁自己的 postMessage 區分；與 client.js 裡的 SOURCE 一致 */
export const PREVIEW_BRIDGE_SOURCE = 'code-immediate-preview';

/**
 * 平台的 Vite 設定在 WebContainer 裡的位置：專案根目錄下平台專用的資料夾，掃描與監看都略過它（不顯示、不存檔）。
 * 不能放在 node_modules 裡：安裝前 node_modules 就存在時，WebContainer 內建的 pnpm 依 lockfile 安裝會以
 * `Invalid package` 失敗（草稿還原後帶著 lockfile 開機就會遇到）。
 */
export const PREVIEW_CONFIG_PATH = `${PLATFORM_DIRECTORY}/vite.config.mjs`;

/** 預覽固定使用的 port：主站只把這個 port 上的 server 當成預覽，使用者自己開的 server 佔不走 */
export const PREVIEW_PORT = 5173;

/**
 * 平台啟動預覽的指令。直接執行 vite 而不是 `scripts.dev`：
 * 使用者怎麼改 scripts 都不影響預覽，也才能指定平台的設定檔。
 */
export const PREVIEW_COMMAND = `pnpm exec vite --config ${PREVIEW_CONFIG_PATH} --port ${PREVIEW_PORT} --strictPort`;

/**
 * 產生平台的 Vite 設定：載入使用者的 vite.config（沒有也可以），在它之上加掛 Console 橋接的 plugin。
 *
 * 使用者的設定是由這份設定自己載入的，Vite 不知道兩者的關係，
 * 所以 plugin 另外監看使用者的設定檔，變更時重啟 server，行為才和直接執行 `vite` 一樣。
 *
 * @param parentOrigin 主站的來源；預覽頁只把訊息傳給這個來源
 */
export function createPreviewBridgeConfig(parentOrigin: string) {
  return `// 由 Code Immediate 產生，用來把預覽頁的 console 傳回編輯器；不屬於專案內容。
import path from 'node:path';
import { loadConfigFromFile, mergeConfig } from 'vite';

const PARENT_ORIGIN = ${JSON.stringify(parentOrigin)};
const CLIENT_SCRIPT = ${JSON.stringify(clientScript)};

function consoleBridge(configFiles) {
  return {
    name: 'code-immediate:console-bridge',
    apply: 'serve',
    transformIndexHtml() {
      return [
        {
          tag: 'script',
          attrs: { 'data-parent-origin': PARENT_ORIGIN },
          children: CLIENT_SCRIPT,
          injectTo: 'head-prepend',
        },
      ];
    },
    configureServer(server) {
      server.watcher.on('change', file => {
        if (configFiles.includes(path.resolve(file))) server.restart();
      });
    },
  };
}

export default async env => {
  const loaded = await loadConfigFromFile(env);
  const configFiles = loaded ? [loaded.path, ...loaded.dependencies].map(file => path.resolve(file)) : [];

  return mergeConfig(loaded?.config ?? {}, { plugins: [consoleBridge(configFiles)] });
};
`;
}

/** 平台要寫進 WebContainer 的檔案，`mount` 用的巢狀結構；與專案的檔案一起掛載 */
export function createPreviewBridgeTree(parentOrigin: string): FileSystemTree {
  return toFileSystemTree([{ path: PREVIEW_CONFIG_PATH, content: createPreviewBridgeConfig(parentOrigin) }]);
}
