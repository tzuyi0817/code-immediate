/*
 * 預覽頁內的橋接腳本：由隱藏 Vite 設定裡的 plugin 以 inline script 注入每一頁的 <head> 最前面，
 * 在使用者的程式之前執行，把 console 與未捕捉的錯誤以 postMessage 傳回主站，並執行主站送來的指令。
 * 這個檔案不會被主站執行，只會以文字（?raw）寫進 WebContainer，所以不能 import 任何東西。
 */
/* eslint-disable no-console -- 這支腳本的工作就是接管 console */
(() => {
  const host = parent;
  const parentOrigin = document.currentScript?.dataset.parentOrigin;

  // 使用者直接開預覽網址時沒有主站可以傳
  if (!parentOrigin || host === globalThis) return;

  const SOURCE = 'code-immediate-preview';
  const HOST_SOURCE = 'code-immediate-host';
  const LEVELS = ['log', 'info', 'warn', 'error', 'debug'];
  /** 物件展開的層數上限；再深的以 {…} 帶過 */
  const MAX_DEPTH = 4;
  /** 值只會放在標籤之間、不會進屬性，所以引號不必跳脫 */
  const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

  /** postMessage 只能傳可複製的資料，而 console 什麼都能印，所以一律先轉成文字 */
  function format(value) {
    if (value instanceof Error) {
      return value.stack || `${value.name}: ${value.message}`;
    }

    if (typeof value !== 'object' || value === null) return String(value);

    try {
      return JSON.stringify(value);
    } catch {
      // 循環參照等無法序列化的物件
      return String(value);
    }
  }

  function escapeHtml(text) {
    return String(text).replaceAll(/[&<>]/g, char => HTML_ESCAPES[char]);
  }

  function span(className, text) {
    return `<span class="${className}">${escapeHtml(text)}</span>`;
  }

  /**
   * 把值轉成語法上色的 HTML；只會產生帶 class 的 span，其餘內容一律跳脫。
   * 主站仍會再消毒一次：預覽頁跑的是使用者的程式，這裡的輸出對主站來說不可信。
   *
   * @param value 要呈現的值
   * @param depth 目前展開到第幾層
   * @param ancestors 目前展開路徑上的物件，用來認出循環參照
   */
  function highlight(value, depth = 0, ancestors = []) {
    if (value === null || value === undefined || typeof value === 'boolean') return span('atom', value);

    if (typeof value === 'number' || typeof value === 'bigint') return span('number', value);
    // 最外層的字串是訊息本身，物件裡的字串才加引號
    if (typeof value === 'string') return span('string', depth === 0 ? value : JSON.stringify(value));

    if (typeof value === 'symbol') return span('atom', value.toString());

    if (typeof value === 'function') return span('def', `ƒ ${value.name || 'anonymous'}()`);

    if (value instanceof Error) return escapeHtml(format(value));

    if (value instanceof Element) return escapeHtml(value.outerHTML);

    if (ancestors.includes(value)) return span('atom', '[Circular]');

    const isList = Array.isArray(value);

    if (depth >= MAX_DEPTH) return isList ? '[…]' : '{…}';

    const path = [...ancestors, value];

    if (isList) return `[${value.map(item => highlight(item, depth + 1, path)).join(', ')}]`;

    const indent = '  '.repeat(depth + 1);
    const lines = Object.entries(value).map(([key, item]) => {
      const label = span('key', `${key}:`);

      return `${indent}${label} ${highlight(item, depth + 1, path)}`;
    });

    return lines.length > 0 ? `{\n${lines.join(',\n')}\n${'  '.repeat(depth)}}` : '{}';
  }

  function toHtml(value) {
    try {
      return highlight(value);
    } catch {
      // getter 丟錯之類的情況；橋接失敗不能影響使用者的頁面
      return escapeHtml(format(value));
    }
  }

  /** html 只有 console 的輸出才附；沒附的（指令原文、未捕捉的錯誤）主站以純文字呈現 message */
  function send(type, message, html) {
    try {
      // 指定目標來源：預覽頁被別的網站嵌入時，內容不會送到那個網站
      host.postMessage({ source: SOURCE, type, message, html }, parentOrigin);
    } catch {
      // 橋接失敗不能影響使用者的頁面
    }
  }

  for (const level of LEVELS) {
    const original = console[level];

    console[level] = (...args) => {
      send(level, args.map(format).join(' '), args.map(toHtml).join(' '));
      original.apply(console, args);
    };
  }

  addEventListener('error', event => {
    send('error', event.message || format(event.error));
  });

  addEventListener('unhandledrejection', event => {
    send('error', `Uncaught (in promise) ${format(event.reason)}`);
  });

  // Console 面板輸入的指令：在預覽頁裡執行，結果與錯誤走上面接管的 console 傳回去
  addEventListener('message', event => {
    // 只執行主站送來的指令；預覽頁自己或其他視窗的 postMessage 都不算
    if (event.source !== host || event.origin !== parentOrigin) return;

    const { source, type, value } = event.data ?? {};

    if (source !== HOST_SOURCE || type !== 'command' || typeof value !== 'string') return;

    send('echo', value);

    try {
      // 間接呼叫 eval：在全域範圍執行，和在瀏覽器的 console 輸入一樣
      // eslint-disable-next-line no-eval -- 執行使用者在 Console 輸入的指令就是這段的工作
      console.log(globalThis.eval(value));
    } catch (error) {
      console.error(error);
    }
  });
})();
