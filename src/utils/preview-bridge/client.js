/*
 * 預覽頁內的橋接腳本：由隱藏 Vite 設定裡的 plugin 以 inline script 注入每一頁的 <head> 最前面，
 * 在使用者的程式之前執行，把 console 與未捕捉的錯誤以 postMessage 傳回主站。
 * 這個檔案不會被主站執行，只會以文字（?raw）寫進 WebContainer，所以不能 import 任何東西。
 */
/* eslint-disable no-console -- 這支腳本的工作就是接管 console */
(() => {
  const host = parent;
  const parentOrigin = document.currentScript?.dataset.parentOrigin;

  // 使用者直接開預覽網址時沒有主站可以傳
  if (!parentOrigin || host === globalThis) return;

  const SOURCE = 'code-immediate-preview';
  const LEVELS = ['log', 'info', 'warn', 'error', 'debug'];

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

  function send(type, message) {
    try {
      // 指定目標來源：預覽頁被別的網站嵌入時，內容不會送到那個網站
      host.postMessage({ source: SOURCE, type, message }, parentOrigin);
    } catch {
      // 橋接失敗不能影響使用者的頁面
    }
  }

  for (const level of LEVELS) {
    const original = console[level];

    console[level] = (...args) => {
      send(level, args.map(format).join(' '));
      original.apply(console, args);
    };
  }

  addEventListener('error', event => {
    send('error', event.message || format(event.error));
  });

  addEventListener('unhandledrejection', event => {
    send('error', `Uncaught (in promise) ${format(event.reason)}`);
  });
})();
