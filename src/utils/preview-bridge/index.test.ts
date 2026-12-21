/* eslint-disable no-console -- 測試的對象就是被接管的 console */
import { isString } from '@/utils/check-type';
import { isIgnoredPath } from '@/utils/project-scan';
import {
  createPreviewBridgeConfig,
  createPreviewBridgeTree,
  PREVIEW_BRIDGE_LEVELS,
  PREVIEW_BRIDGE_SOURCE,
  PREVIEW_COMMAND,
  PREVIEW_CONFIG_PATH,
  PREVIEW_PORT,
} from '.';

const PARENT_ORIGIN = 'https://code-immediate.test';

/** 取出設定檔裡內嵌的橋接腳本（以 JSON 字串常值存放） */
function extractClientScript(config: string) {
  const literal = /const CLIENT_SCRIPT = (".*");\n/u.exec(config)?.[1];

  const script: unknown = literal ? JSON.parse(literal) : null;

  if (!isString(script)) throw new Error('設定檔裡找不到橋接腳本');

  return script;
}

describe('預覽橋接的隱藏 Vite 設定', () => {
  it('放在平台專用的資料夾，不會被掃描帶回專案（不顯示、不存檔）', () => {
    expect(PREVIEW_CONFIG_PATH).toBe('.code-immediate/vite.config.mjs');
    expect(isIgnoredPath(PREVIEW_CONFIG_PATH)).toBe(true);
  });

  it('不放在 node_modules 裡：安裝前就有 node_modules 會讓 WebContainer 的 pnpm 依 lockfile 安裝失敗', () => {
    expect(PREVIEW_CONFIG_PATH.split('/')).not.toContain('node_modules');
  });

  it('載入使用者的 vite.config，並在它之上加掛橋接 plugin', () => {
    const config = createPreviewBridgeConfig(PARENT_ORIGIN);

    expect(config).toContain("import { loadConfigFromFile, mergeConfig } from 'vite';");
    expect(config).toContain('await loadConfigFromFile(env)');
    expect(config).toContain('mergeConfig(loaded?.config ?? {}, { plugins: [consoleBridge(configFiles)] })');
  });

  it('把主站的來源交給橋接腳本，作為 postMessage 的目標', () => {
    const config = createPreviewBridgeConfig(PARENT_ORIGIN);

    expect(config).toContain(`const PARENT_ORIGIN = ${JSON.stringify(PARENT_ORIGIN)};`);
    expect(config).toContain("attrs: { 'data-parent-origin': PARENT_ORIGIN }");
  });

  it('來源字串裡的特殊字元不會跳出字串常值', () => {
    const config = createPreviewBridgeConfig('https://a.test";process.exit();"');

    expect(config).toContain(String.raw`const PARENT_ORIGIN = "https://a.test\";process.exit();\"";`);
  });

  it('以 mount 用的巢狀結構提供設定檔', () => {
    expect(createPreviewBridgeTree(PARENT_ORIGIN)).toEqual({
      '.code-immediate': {
        directory: {
          'vite.config.mjs': { file: { contents: createPreviewBridgeConfig(PARENT_ORIGIN) } },
        },
      },
    });
  });

  it('平台的啟動指令直接執行 vite 並指定隱藏設定與固定的 port，不經過 scripts.dev', () => {
    expect(PREVIEW_COMMAND).toBe(`pnpm exec vite --config ${PREVIEW_CONFIG_PATH} --port ${PREVIEW_PORT} --strictPort`);
  });
});

describe('預覽頁內的橋接腳本', () => {
  const postMessage = vi.fn();
  const originals = Object.fromEntries(PREVIEW_BRIDGE_LEVELS.map(level => [level, console[level]]));
  const listeners: [string, EventListenerOrEventListenerObject][] = [];

  /**
   * 像 plugin 注入的那樣，以帶有 data-parent-origin 的 script 執行橋接腳本。
   * 測試環境的 jsdom 不執行 inline script，所以直接執行腳本文字，並補上它執行時看得到的 currentScript。
   */
  function inject({ embedded = true } = {}) {
    const script = document.createElement('script');

    script.dataset.parentOrigin = PARENT_ORIGIN;
    vi.spyOn(document, 'currentScript', 'get').mockReturnValue(script);

    if (embedded) vi.stubGlobal('parent', { postMessage });

    // eslint-disable-next-line sonarjs/code-eval -- 要執行的就是產生出來的腳本文字本身
    new Function(extractClientScript(createPreviewBridgeConfig(PARENT_ORIGIN)))();
  }

  beforeEach(() => {
    // 記下腳本掛上的監聽器，測試結束時拆掉，才不會一個測試的監聽器回應下一個測試的事件
    const original = addEventListener.bind(globalThis);

    vi.spyOn(globalThis, 'addEventListener').mockImplementation((...args: Parameters<typeof addEventListener>) => {
      listeners.push([args[0], args[1]]);
      original(...args);
    });

    for (const level of PREVIEW_BRIDGE_LEVELS) {
      console[level] = vi.fn();
    }
  });

  afterEach(() => {
    for (const [type, listener] of listeners.splice(0)) {
      removeEventListener(type, listener);
    }

    Object.assign(console, originals);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    postMessage.mockReset();
  });

  it.each(PREVIEW_BRIDGE_LEVELS)('console.%s 的內容傳給主站，並照常印在預覽頁自己的 console', level => {
    const original = console[level];

    inject();
    console[level]('hello', 42);

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: level, message: 'hello 42' },
      PARENT_ORIGIN,
    );
    expect(original).toHaveBeenCalledExactlyOnceWith('hello', 42);
  });

  it('物件以 JSON 呈現，Error 以堆疊呈現，無法序列化的值退回字串', () => {
    const circular: Record<string, unknown> = {};
    const error = new Error('boom');

    circular.self = circular;
    inject();
    console.log({ a: 1 }, [1, 'two'], null, undefined, error, circular);

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: `{"a":1} [1,"two"] null undefined ${error.stack} [object Object]` }),
      PARENT_ORIGIN,
    );
  });

  it('未捕捉的錯誤以 error 傳給主站', () => {
    inject();
    dispatchEvent(new ErrorEvent('error', { message: 'Uncaught Error: boom' }));

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: 'Uncaught Error: boom' },
      PARENT_ORIGIN,
    );
  });

  it('未處理的 Promise rejection 以 error 傳給主站', () => {
    const event = Object.assign(new Event('unhandledrejection'), { reason: 'nope' });

    inject();
    dispatchEvent(event);

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: 'Uncaught (in promise) nope' },
      PARENT_ORIGIN,
    );
  });

  it('傳送失敗（例如內容無法複製）時不影響預覽頁自己的 console', () => {
    const original = console.log;

    postMessage.mockImplementation(() => {
      throw new Error('DataCloneError');
    });
    inject();

    expect(() => console.log('hello')).not.toThrow();
    expect(original).toHaveBeenCalledExactlyOnceWith('hello');
  });

  it('預覽頁不是嵌在主站裡（使用者直接開預覽網址）時不做任何事', () => {
    const original = console.log;

    inject({ embedded: false });

    expect(console.log).toBe(original);
    expect(addEventListener).not.toHaveBeenCalled();
  });
});
