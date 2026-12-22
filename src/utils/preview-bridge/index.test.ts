/* eslint-disable no-console -- 測試的對象就是被接管的 console */
import clientScript from './client.js?raw';
import {
  createPreviewBridgeCommand,
  createPreviewBridgeScript,
  parsePreviewBridgeMessage,
  PREVIEW_BRIDGE_HOST_SOURCE,
  PREVIEW_BRIDGE_LEVELS,
  PREVIEW_BRIDGE_SOURCE,
  PREVIEW_COMMAND,
  PREVIEW_PORT,
  sanitizeConsoleHtml,
} from '.';

const PARENT_ORIGIN = 'https://code-immediate.test';

/** 模擬 postMessage 送進預覽頁的訊息；jsdom 的 MessageEvent 不接受假的 source，所以事後補上 */
function receiveFromHost(data: unknown, { origin = PARENT_ORIGIN, source = parent as unknown } = {}) {
  const event = new MessageEvent('message', { data, origin });

  Object.defineProperty(event, 'source', { value: source });
  dispatchEvent(event);
}

describe('createPreviewBridgeScript', () => {
  it('把主站的來源寫進腳本，作為 postMessage 的目標', () => {
    const script = createPreviewBridgeScript(PARENT_ORIGIN);

    expect(script).toContain(`const parentOrigin = ${JSON.stringify(PARENT_ORIGIN)};`);
    expect(script).not.toContain('__CODE_IMMEDIATE_PARENT_ORIGIN__');
  });

  it('來源字串裡的特殊字元不會跳出字串常值', () => {
    const script = createPreviewBridgeScript("https://a.test';alert(1);'");

    expect(script).toContain('const parentOrigin = "https://a.test\';alert(1);\'";');
  });

  it('來源裡的 $ 不會被當成替換樣式', () => {
    expect(createPreviewBridgeScript("https://a$&b$'c.test")).toContain(`const parentOrigin = "https://a$&b$'c.test";`);
  });

  it('平台的啟動指令直接執行 vite 並固定 port，不經過 scripts.dev', () => {
    expect(PREVIEW_COMMAND).toBe(`pnpm exec vite --port ${PREVIEW_PORT} --strictPort`);
  });
});

describe('預覽頁內的橋接腳本', () => {
  const postMessage = vi.fn();
  const originals = Object.fromEntries(PREVIEW_BRIDGE_LEVELS.map(level => [level, console[level]]));
  const listeners: [string, EventListenerOrEventListenerObject][] = [];

  /**
   * 像 WebContainer 注入預覽頁那樣執行橋接腳本。
   * 測試環境的 jsdom 不執行 inline script，所以直接執行腳本文字。
   */
  function inject({ embedded = true } = {}) {
    if (embedded) vi.stubGlobal('parent', { postMessage });

    // eslint-disable-next-line sonarjs/code-eval -- 要執行的就是產生出來的腳本文字本身
    new Function(createPreviewBridgeScript(PARENT_ORIGIN))();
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

  it('Vite client 的連線與 HMR 除錯訊息不傳給主站，但照常印在預覽頁自己的 console', () => {
    const original = console.debug;

    inject();
    // 直接寫成一個字串的（connecting、connected、css hot updated）
    console.debug('[vite] connecting...');
    console.debug('[vite] css hot updated: /src/style.css');
    // 經 HMR logger 印的：`console.debug("[vite]", ...msg)`，前綴是獨立的第一個參數
    console.debug('[vite]', 'hot updated: /src/main.ts');

    expect(postMessage).not.toHaveBeenCalled();
    expect(original).toHaveBeenCalledTimes(3);
  });

  it('Vite 的錯誤與使用者自己的 debug 照常傳給主站', () => {
    inject();
    console.error('[vite] Internal Server Error');
    console.debug('[vite]-like but mine', 1);
    console.debug('my debug');

    expect(postMessage.mock.calls.map(([data]: unknown[]) => data)).toEqual([
      expect.objectContaining({ type: 'error', message: '[vite] Internal Server Error' }),
      expect.objectContaining({ type: 'debug', message: '[vite]-like but mine 1' }),
      expect.objectContaining({ type: 'debug', message: 'my debug' }),
    ]);
  });

  it.each(PREVIEW_BRIDGE_LEVELS)('console.%s 的內容傳給主站，並照常印在預覽頁自己的 console', level => {
    const original = console[level];

    inject();
    console[level]('hello', 42);

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      {
        source: PREVIEW_BRIDGE_SOURCE,
        type: level,
        message: 'hello 42',
        html: '<span class="string">hello</span> <span class="number">42</span>',
      },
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

  it('無法序列化又沒有原型的物件不會讓 console 丟錯：照常印出，並以型別標記傳給主站', () => {
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, { n: 1n });
    const original = console.log;

    inject();

    expect(() => console.log(bare)).not.toThrow();
    expect(original).toHaveBeenCalledExactlyOnceWith(bare);
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'log', message: '[object Object]' }),
      PARENT_ORIGIN,
    );
  });

  it('以沒有原型的物件 reject 的 Promise 照常回報', () => {
    const reason = Object.assign(Object.create(null) as Record<string, unknown>, { n: 1n });
    const event = Object.assign(new Event('unhandledrejection'), { reason });

    inject();

    expect(() => dispatchEvent(event)).not.toThrow();
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: 'Uncaught (in promise) [object Object]' },
      PARENT_ORIGIN,
    );
  });

  it('另外附上語法上色的 HTML：物件逐行展開，字串、數字、常值與鍵各有 class', () => {
    inject();
    console.log({ id: 1, name: 'vue', tags: [true, null] });

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        html: [
          '{',
          '  <span class="key">id:</span> <span class="number">1</span>,',
          '  <span class="key">name:</span> <span class="string">"vue"</span>,',
          '  <span class="key">tags:</span> [<span class="atom">true</span>, <span class="atom">null</span>]',
          '}',
        ].join('\n'),
      }),
      PARENT_ORIGIN,
    );
  });

  it('Date、RegExp 這類沒有可列舉屬性的內建物件以自己的字串表示呈現，不會變成 {}', () => {
    const date = new Date(0);

    inject();
    console.log(date, /a+/g, new Map([[1, 2]]));

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        html: [
          `<span class="def">${String(date)}</span>`,
          '<span class="def">/a+/g</span>',
          '<span class="def">[object Map]</span>',
        ].join(' '),
      }),
      PARENT_ORIGIN,
    );
  });

  it('物件裡的 Date 也以字串表示呈現', () => {
    const date = new Date(0);

    inject();
    console.log({ at: date });

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        html: `{\n  <span class="key">at:</span> <span class="def">${String(date)}</span>\n}`,
      }),
      PARENT_ORIGIN,
    );
  });

  it('空的一般物件與陣列照常呈現成 {} 與 []', () => {
    inject();
    console.log({}, [], Object.create(null));

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ html: '{} [] {}' }), PARENT_ORIGIN);
  });

  it('內容裡的 HTML 標記與鍵名都先跳脫，不會變成真的標記', () => {
    inject();
    console.log('<img src=x onerror=alert(1)>', { '<b>': 1 });

    const [{ html }] = postMessage.mock.calls[0];

    expect(html).toContain('<span class="string">&lt;img src=x onerror=alert(1)&gt;</span>');
    expect(html).toContain('<span class="key">&lt;b&gt;:</span>');
  });

  it('循環參照與過深的物件不會讓上色無限遞迴', () => {
    const circular: Record<string, unknown> = {};
    const deep = { a: { b: { c: { d: { e: 1 } } } } };

    circular.self = circular;
    inject();
    console.log(circular, deep);

    const [{ html }] = postMessage.mock.calls[0];

    expect(html).toContain('<span class="key">self:</span> <span class="atom">[Circular]</span>');
    expect(html).toContain('<span class="key">d:</span> {…}');
  });

  describe('主站送來的指令', () => {
    it('先回傳指令原文（echo），再執行並把結果以 log 傳回', () => {
      inject();
      receiveFromHost(createPreviewBridgeCommand('1 + 2'));

      expect(postMessage).toHaveBeenNthCalledWith(
        1,
        { source: PREVIEW_BRIDGE_SOURCE, type: 'echo', message: '1 + 2' },
        PARENT_ORIGIN,
      );
      expect(postMessage).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ type: 'log', message: '3', html: '<span class="number">3</span>' }),
        PARENT_ORIGIN,
      );
    });

    it('指令執行失敗時把錯誤以 error 傳回', () => {
      inject();
      receiveFromHost(createPreviewBridgeCommand('notDefinedAnywhere'));

      expect(postMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'error', message: expect.stringContaining('notDefinedAnywhere') }),
        PARENT_ORIGIN,
      );
    });

    it('不是主站送來的（來源或視窗不符）不執行', () => {
      inject();
      receiveFromHost(createPreviewBridgeCommand('1 + 2'), { origin: 'https://evil.test' });
      receiveFromHost(createPreviewBridgeCommand('1 + 2'), { source: {} });

      expect(postMessage).not.toHaveBeenCalled();
    });

    it('格式不符的訊息（預覽頁自己的 postMessage）不執行', () => {
      inject();
      receiveFromHost({ type: 'command', value: '1 + 2' });
      receiveFromHost({ source: PREVIEW_BRIDGE_HOST_SOURCE, type: 'command', value: 42 });
      receiveFromHost(null);

      expect(postMessage).not.toHaveBeenCalled();
    });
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

  it('沒有寫入主站來源的原始腳本不做任何事', () => {
    const original = console.log;

    vi.stubGlobal('parent', { postMessage });
    // eslint-disable-next-line sonarjs/code-eval -- 要執行的就是腳本文字本身
    new Function(clientScript)();

    expect(console.log).toBe(original);
    expect(addEventListener).not.toHaveBeenCalled();
  });

  it('預覽頁不是嵌在主站裡（使用者直接開預覽網址）時不做任何事', () => {
    const original = console.log;

    inject({ embedded: false });

    expect(console.log).toBe(original);
    expect(addEventListener).not.toHaveBeenCalled();
  });
});

describe('parsePreviewBridgeMessage', () => {
  const message = { source: PREVIEW_BRIDGE_SOURCE, type: 'log', message: 'hi', html: 'hi' };

  it('格式正確的橋接訊息原樣取出', () => {
    expect(parsePreviewBridgeMessage({ ...message, extra: true })).toEqual(message);
    expect(parsePreviewBridgeMessage({ ...message, type: 'echo' })).toEqual({ ...message, type: 'echo' });
  });

  it('HTML 可以不附（指令原文、未捕捉的錯誤）', () => {
    const plain = { source: PREVIEW_BRIDGE_SOURCE, type: 'echo', message: '1 + 2' };

    expect(parsePreviewBridgeMessage(plain)).toEqual(plain);
  });

  it.each([
    ['不是物件', 'log'],
    ['空值', null],
    ['識別字串不符', { ...message, source: 'someone-else' }],
    ['不認得的種類', { ...message, type: 'table' }],
    ['內容不是字串', { ...message, message: 42 }],
    ['HTML 不是字串', { ...message, html: { toString: (): string => '<img>' } }],
  ])('%s的訊息不接受', (_, data) => {
    expect(parsePreviewBridgeMessage(data)).toBeNull();
  });
});

describe('sanitizeConsoleHtml', () => {
  it('保留上色用的 span 與 class', () => {
    const html = '{\n  <span class="key">id:</span> <span class="number">1</span>\n}';

    expect(sanitizeConsoleHtml(html)).toBe(html);
  });

  it('移除 span 以外的標記，只留下文字', () => {
    expect(sanitizeConsoleHtml('<img src=x onerror=alert(1)><a href="javascript:alert(1)">link</a>')).toBe('link');
    expect(sanitizeConsoleHtml('<script>alert(1)</script>safe')).toBe('safe');
  });

  it('移除 class 以外的屬性', () => {
    expect(sanitizeConsoleHtml('<span class="string" style="position:fixed" onclick="alert(1)">x</span>')).toBe(
      '<span class="string">x</span>',
    );
  });

  it('不在上色名單裡的 class 不保留，預覽頁不能借用主站的樣式蓋住畫面', () => {
    expect(sanitizeConsoleHtml('<span class="fixed inset-0 z-50">x</span>')).toBe('<span>x</span>');
    expect(sanitizeConsoleHtml('<span class="string fixed">x</span>')).toBe('<span>x</span>');
  });
});
