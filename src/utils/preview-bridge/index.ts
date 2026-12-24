import DOMPurify from 'dompurify';
import { isObject, isString } from '@/utils/check-type';
import clientScript from './client/index.js?raw';

/** 橋接腳本接管的 console 層級；client/index.js 不能 import，裡面的 LEVELS 是另外寫的，由測試逐一對照 */
export const PREVIEW_BRIDGE_LEVELS = ['log', 'info', 'warn', 'error', 'debug'] as const;

/** 橋接訊息的種類：console 的層級（未捕捉的錯誤算 error），以及 Console 面板輸入的指令原文（echo） */
export const PREVIEW_BRIDGE_TYPES = [...PREVIEW_BRIDGE_LEVELS, 'echo'] as const;

export type PreviewBridgeMessageType = (typeof PREVIEW_BRIDGE_TYPES)[number];

/** 預覽頁以 postMessage 傳回主站的訊息 */
export interface PreviewBridgeMessage {
  source: typeof PREVIEW_BRIDGE_SOURCE;
  type: PreviewBridgeMessageType;
  /** console 的各個參數轉成文字後以空白相連 */
  message: string;
  /** 同一份內容加上語法上色的 HTML，console 的輸出才有；由預覽頁產生，主站必須先消毒才能呈現 */
  html?: string;
}

/** 橋接訊息的識別字串，用來和預覽頁自己的 postMessage 區分；與 client/index.js 裡的 SOURCE 一致 */
export const PREVIEW_BRIDGE_SOURCE = 'code-immediate-preview';

/** 主站送進預覽頁的訊息的識別字串；與 client/index.js 裡的 HOST_SOURCE 一致 */
export const PREVIEW_BRIDGE_HOST_SOURCE = 'code-immediate-host';

/** 上色用的 class；與 client/index.js 的 highlight 產生的一致，ConsoleView 的樣式也只認這些 */
const HIGHLIGHT_CLASSES = new Set(['atom', 'number', 'string', 'key', 'def']);

const purifier = DOMPurify(globalThis);

// 只留下 span 與 class；data-* 與 aria-* 不受 ALLOWED_ATTR 限制，要另外關掉
purifier.setConfig({
  ALLOWED_TAGS: ['span'],
  ALLOWED_ATTR: ['class'],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
});

// class 只留上色名單裡的：預覽頁不可信，不能讓它借用主站的樣式（例如 fixed inset-0）蓋住畫面
purifier.addHook('uponSanitizeAttribute', (_, data) => {
  if (data.attrName === 'class' && !HIGHLIGHT_CLASSES.has(data.attrValue)) {
    data.keepAttr = false;
  }
});

function isMessageType(value: unknown): value is PreviewBridgeMessageType {
  const types: readonly unknown[] = PREVIEW_BRIDGE_TYPES;

  return types.includes(value);
}

/**
 * 驗證 postMessage 收到的資料是不是橋接訊息；不是就回傳 null。
 * 只檢查格式，訊息是不是真的來自預覽 iframe 要由呼叫端以 event.source 與 event.origin 判斷。
 */
export function parsePreviewBridgeMessage(data: unknown): PreviewBridgeMessage | null {
  if (!isObject(data)) return null;

  const { source, type, message, html } = data;

  if (source !== PREVIEW_BRIDGE_SOURCE || !isMessageType(type) || !isString(message)) return null;

  if (html !== undefined && !isString(html)) return null;

  return { source, type, message, html };
}

/** 預覽頁回報自己出過錯（未捕捉的錯誤、Vue 熱更新失敗）；不是 Console 的訊息，格式同樣只檢查、不判斷來源 */
export function isPreviewCrashReport(data: unknown) {
  return isObject(data) && data.source === PREVIEW_BRIDGE_SOURCE && data.type === 'crash';
}

/** 預覽頁回報新的頁面開始載入，這時還沒執行使用者的程式；格式同樣只檢查、不判斷來源 */
export function isPreviewLoadReport(data: unknown) {
  return isObject(data) && data.source === PREVIEW_BRIDGE_SOURCE && data.type === 'load';
}

/** 預覽頁回報熱更新接不上、但重新載入就會好；格式同樣只檢查、不判斷來源 */
export function isPreviewStaleReport(data: unknown) {
  return isObject(data) && data.source === PREVIEW_BRIDGE_SOURCE && data.type === 'stale';
}

/** 消毒預覽頁傳來的上色 HTML：只留下 span 與名單內的 class，其餘標記與屬性一律移除 */
export function sanitizeConsoleHtml(html: string) {
  return purifier.sanitize(html);
}

/** 主站要預覽頁執行的指令；以 postMessage 送給預覽 iframe */
export function createPreviewBridgeCommand(value: string) {
  return { source: PREVIEW_BRIDGE_HOST_SOURCE, type: 'command', value } as const;
}

/** 告訴預覽頁檔案已經寫入，Vite 也有時間處理過了；預覽頁據此確認失敗的熱更新恢復了沒 */
export function createPreviewBridgeWritten() {
  return { source: PREVIEW_BRIDGE_HOST_SOURCE, type: 'written' } as const;
}

/** 預覽固定使用的 port：主站只把這個 port 上的 server 當成預覽，使用者另外開在其他 port 的 server 佔不走 */
export const PREVIEW_PORT = 5173;

/**
 * 平台啟動預覽的指令。直接執行 vite 而不是 `scripts.dev`：使用者怎麼改 scripts 都不影響預覽。
 * 使用者自己執行 scripts.dev（樣板裡就是 vite）也會落在同一個 port，而且同樣有 Console 橋接。
 */
export const PREVIEW_COMMAND = `pnpm exec vite --port ${PREVIEW_PORT} --strictPort`;

/** client/index.js 裡等著被換成主站來源的字串常值 */
const PARENT_ORIGIN_PLACEHOLDER = "'__CODE_IMMEDIATE_PARENT_ORIGIN__'";

/**
 * 產生注入預覽頁的橋接腳本：把主站的來源寫進 client/index.js，作為 postMessage 的目標與指令來源的驗證。
 * 交給 WebContainer 的 setPreviewScript，之後每個預覽頁的 HTML 回應都會帶著它，與 server 的啟動方式無關。
 *
 * @param parentOrigin 主站的來源；預覽頁只把訊息傳給這個來源
 */
export function createPreviewBridgeScript(parentOrigin: string) {
  // 以函式提供替換值：字串裡的 $& 之類會被 replace 當成特殊樣式
  return clientScript.replace(PARENT_ORIGIN_PLACEHOLDER, () => JSON.stringify(parentOrigin));
}
