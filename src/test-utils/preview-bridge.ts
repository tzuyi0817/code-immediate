/* eslint-disable no-console -- 測試的對象就是被接管的 console */
import { createPreviewBridgeScript, PREVIEW_BRIDGE_LEVELS } from '@/utils/preview-bridge';
import type { Mock } from 'vitest';

export const PARENT_ORIGIN = 'https://code-immediate.test';

/** 模擬 postMessage 送進預覽頁的訊息；jsdom 的 MessageEvent 不接受假的 source，所以事後補上 */
export function receiveFromHost(data: unknown, { origin = PARENT_ORIGIN, source = parent as unknown } = {}) {
  const event = new MessageEvent('message', { data, origin });

  Object.defineProperty(event, 'source', { value: source });
  dispatchEvent(event);
}

/** 模擬頁面宣告同名的全域變數；測試工具自己也要用這些全域，所以執行完立刻還原 */
export function withPageGlobal(name: string, run: () => void) {
  vi.stubGlobal(name, { mine: true });

  try {
    run();
  } finally {
    vi.unstubAllGlobals();
  }
}

/**
 * 在 describe 裡呼叫一次：每個測試前後替換與還原 console、監聽器，並提供注入橋接腳本的方法。
 * 腳本會接管全域的 console 並掛上監聽器，沒拆乾淨的話，會替下一個測試的事件送出回報。
 */
export function setupPreviewBridge() {
  const postMessage: Mock = vi.fn();
  const originals = Object.fromEntries(PREVIEW_BRIDGE_LEVELS.map(level => [level, console[level]]));
  const listeners: Parameters<typeof addEventListener>[] = [];

  /**
   * 像 WebContainer 注入預覽頁那樣執行橋接腳本。
   * 測試環境的 jsdom 不執行 inline script，所以直接執行腳本文字。
   * 啟動時的載入回報預設先清掉，讓測試只看之後送出的訊息。
   */
  function inject({ embedded = true, keepLoadReport = false } = {}) {
    if (embedded) vi.stubGlobal('parent', { postMessage });

    // eslint-disable-next-line sonarjs/code-eval -- 要執行的就是產生出來的腳本文字本身
    new Function(createPreviewBridgeScript(PARENT_ORIGIN))();

    if (!keepLoadReport) postMessage.mockClear();
  }

  beforeEach(() => {
    // 記下腳本掛上的監聽器，測試結束時拆掉，才不會一個測試的監聽器回應下一個測試的事件
    const original = addEventListener.bind(globalThis);

    vi.spyOn(globalThis, 'addEventListener').mockImplementation((...args: Parameters<typeof addEventListener>) => {
      listeners.push(args);
      original(...args);
    });

    for (const level of PREVIEW_BRIDGE_LEVELS) {
      console[level] = vi.fn();
    }
  });

  afterEach(() => {
    // 選項也要一樣：捕獲階段的監聽器不帶同樣的選項拆不掉
    for (const args of listeners.splice(0)) {
      removeEventListener(...args);
    }

    Object.assign(console, originals);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    postMessage.mockReset();
  });

  return { inject, postMessage };
}
