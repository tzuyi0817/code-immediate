/* eslint-disable no-console -- 模擬 Vite client 印出的訊息 */
import { PARENT_ORIGIN, receiveFromHost, setupPreviewBridge } from '@/test-utils/preview-bridge';
import { createPreviewBridgeScript, createPreviewBridgeWritten, isPreviewStaleReport } from '@/utils/preview-bridge';

/** 主站通知檔案已寫入，並等預覽頁確認完 */
export async function notifyWritten() {
  receiveFromHost(createPreviewBridgeWritten());
  await vi.advanceTimersByTimeAsync(0);
}

/**
 * 在 describe 裡呼叫一次：每個測試前注入橋接腳本，並備妥熱更新失敗後的頁面：
 * 有錯誤遮罩、時間由假計時器控制，抓取與載入檔案都換成替身（預設都成功）。
 */
export function setupPreviewRecovery() {
  const { postMessage } = setupPreviewBridge();
  const importModule = vi.fn<(url: string) => Promise<unknown>>();
  const fetchFile = vi.fn<(url: string) => Promise<Response>>();
  const script = () => new Response('', { headers: { 'content-type': 'text/javascript' } });
  const overlay = document.createElement('vite-error-overlay');
  const overlayContent = overlay.attachShadow({ mode: 'open' });
  // Vite 的遮罩自己提供 close，會一併移除鍵盤的監聽
  Object.assign(overlay, { close: () => overlay.remove() });
  /**
   * Vite 送來的錯誤；預設是第一次失敗時的錯誤。
   * React 的語法錯誤沒有 loc（line 是 null），第一行都一樣，原因與位置寫在後面幾行
   */
  const createError = ({
    file = '/src/Foo.vue',
    line = 1,
    message = 'Invalid end tag.',
  }: { file?: string; line?: number | null; message?: string } = {}) => ({
    message: `${message}\n1  |  const a = ;\n   |            ^`,
    id: `${file}?import&t=1`,
    loc: line === null ? undefined : { file: `${file}?import&t=1`, line, column: 14 },
  });
  /** 錯誤遮罩的內容，結構與 Vite 的遮罩相同：訊息不含程式碼片段，檔案路徑不含查詢字串，後面接著位置 */
  const describeError = ({ message, id, loc }: ReturnType<typeof createError>) => {
    const file = id.split('?', 1)[0] + (loc ? `:${loc.line}:${loc.column}` : '');
    const text = message.split('\n1  |', 1)[0];

    overlayContent.innerHTML = `<span class="message-body">${text}</span><pre class="file">${file}</pre>`;
  };
  /** 與 Vite client 印出的參數相同 */
  const fail = (path: string) => {
    console.error(
      '[vite]',
      `Failed to reload ${path}. This could be due to syntax errors or importing non-existent modules. (see errors above)`,
    );
  };
  const isStale = () => postMessage.mock.calls.some(([data]: unknown[]) => isPreviewStaleReport(data));

  beforeEach(() => {
    // 要在注入前啟用：腳本一開始就存下原生的 setTimeout
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    importModule.mockReset().mockResolvedValue({});
    fetchFile.mockReset().mockImplementation(() => Promise.resolve(script()));
    vi.stubGlobal('parent', { postMessage });
    vi.stubGlobal('fetch', fetchFile);
    describeError(createError());
    document.body.append(overlay);
    // 測試環境不能在 new Function 裡動態 import，換成替身
    // eslint-disable-next-line sonarjs/code-eval -- 要執行的就是產生出來的腳本文字本身
    new Function(
      'importModule',
      createPreviewBridgeScript(PARENT_ORIGIN).replaceAll(/\bimport\((?=url|client)/g, 'importModule('),
    )(importModule);
  });

  afterEach(() => {
    vi.useRealTimers();
    overlay.remove();
  });

  return { postMessage, importModule, fetchFile, script, overlay, createError, describeError, fail, isStale };
}

/** 同 setupPreviewRecovery，但頁面上還有 Vite client，收得到熱更新的事件 */
export function setupPreviewRecoveryWithVite() {
  const recovery = setupPreviewRecovery();
  const { importModule, overlay, fail } = recovery;
  const client = document.createElement('script');
  const on = vi.fn<(event: string, listener: (payload: unknown) => void) => void>();
  const emit = (name: string, payload: unknown) => {
    for (const [event, listener] of on.mock.calls) {
      if (event === name) listener(payload);
    }
  };
  /**
   * Vite 收到一次熱更新：發出事件，逐一套用，再發出事件；頁面沒載入過的檔案（skipped）會略過，什麼都不印。
   * 套用後才發現自己接不下來的檔案（invalidated）會請 Vite 再送一次更新給引入它的檔案，那一次帶有 firstInvalidatedBy
   */
  const update = (
    { failed = [], applied = [], skipped = [], invalidated = [] }: Partial<Record<string, string[]>>,
    firstInvalidatedBy?: string,
  ) => {
    const payload = {
      updates: [
        ...[...new Set([...failed, ...applied, ...skipped])].map(path => ({
          type: 'js-update',
          // 由引入它的檔案接手時，印出的是「更新的檔案 via 接手的檔案」
          path: path.split(' via ').at(-1),
          acceptedPath: path.split(' via ', 1)[0],
          firstInvalidatedBy,
        })),
        // 以 <link> 引入的樣式：Vite 另外印一種訊息，不算被略過
        { type: 'css-update', path: '/public/link.css', acceptedPath: '/public/link.css' },
      ],
    };

    emit('vite:beforeUpdate', payload);
    // Vite 收到任何更新都會先清掉錯誤遮罩
    overlay.remove();
    for (const path of failed) fail(path);
    for (const path of invalidated) emit('vite:invalidate', { path });
    for (const path of [...failed, ...applied]) console.debug('[vite]', `hot updated: ${path}`);
    emit('vite:afterUpdate', payload);
  };

  beforeEach(() => {
    client.type = 'module';
    client.src = '/@vite/client';
    document.head.append(client);
    on.mockReset();
    importModule.mockImplementation(url =>
      Promise.resolve(url === client.src ? { createHotContext: () => ({ on }) } : {}),
    );
  });

  afterEach(() => client.remove());

  return { ...recovery, client, on, emit, update };
}
