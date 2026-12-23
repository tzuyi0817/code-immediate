/* eslint-disable no-console -- 測試的對象就是被接管的 console */
import clientScript from './client.js?raw';
import {
  createPreviewBridgeCommand,
  createPreviewBridgeScript,
  isPreviewCrashReport,
  isPreviewLoadReport,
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

  it('啟動時先回報新的頁面載入了，之後的出錯才算在這個頁面上', () => {
    inject({ keepLoadReport: true });
    dispatchEvent(new ErrorEvent('error', { message: 'Uncaught Error: boom' }));

    const reports = postMessage.mock.calls.map(([data]: unknown[]) => data);

    expect(postMessage.mock.calls[0]?.[1]).toBe(PARENT_ORIGIN);
    expect(reports.findIndex(isPreviewLoadReport)).toBe(0);
    expect(reports.filter(isPreviewLoadReport)).toHaveLength(1);
    expect(reports.findIndex(isPreviewCrashReport)).toBeGreaterThan(0);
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

    expect(postMessage).toHaveBeenCalledWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: 'Uncaught Error: boom' },
      PARENT_ORIGIN,
    );
  });

  it.each(['ResizeObserver loop completed with undelivered notifications.', 'ResizeObserver loop limit exceeded'])(
    '瀏覽器的通知「%s」不算頁面出過錯，但照樣傳給主站顯示',
    message => {
      inject();
      dispatchEvent(new ErrorEvent('error', { message }));

      expect(postMessage).toHaveBeenCalledExactlyOnceWith(
        { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message },
        PARENT_ORIGIN,
      );
    },
  );

  it.each([
    ['訊息開頭是 Uncaught', { message: 'Uncaught Error: ResizeObserver loop limit exceeded' }],
    ['訊息沒有前綴，但帶著丟出的值', { message: 'ResizeObserver loop', error: 'ResizeObserver loop' }],
  ])('使用者自己丟出的錯誤提到 ResizeObserver loop 時，仍算頁面出過錯：%s', (_name, init) => {
    inject();
    dispatchEvent(new ErrorEvent('error', init));

    expect(postMessage.mock.calls.some(([data]: unknown[]) => isPreviewCrashReport(data))).toBe(true);
  });

  it('error 事件的 message 不是字串時，橋接不會自己丟錯，照常回報出過錯', () => {
    const onError = vi.fn();

    inject();
    addEventListener('error', onError);
    dispatchEvent(Object.assign(new Event('error'), { message: { a: 1 } }));

    // 監聽器丟錯會再觸發一次 error 事件
    expect(onError).toHaveBeenCalledOnce();
    expect(postMessage.mock.calls.filter(([data]: unknown[]) => isPreviewCrashReport(data))).toHaveLength(1);
  });

  it.each([
    ['預覽頁自己的模組（例如 .vue 編譯錯誤）', '<script type="module" src="/src/main.js"></script>', true],
    ['inline 模組', '<script type="module"></script>', true],
    ['外部網站的模組', '<script type="module" src="https://cdn.test/lib.js"></script>', false],
    ['不是模組的腳本', '<script src="/legacy.js"></script>', false],
    ['圖片', '<img src="/logo.png" alt="">', false],
  ])('載入失敗時，只有預覽頁自己的模組算頁面出過錯：%s', (_name, html, expected) => {
    const element = document.createRange().createContextualFragment(html).firstElementChild;

    if (!element) throw new Error('沒有建立元素');

    // jsdom 不會真的載入，直接派送瀏覽器在載入失敗時發出的事件：不冒泡，只有捕獲階段收得到
    document.head.append(element);
    onTestFinished(() => element.remove());
    inject();
    element.dispatchEvent(new Event('error'));

    expect(postMessage.mock.calls.some(([data]: unknown[]) => isPreviewCrashReport(data))).toBe(expected);
  });

  it('未處理的 Promise rejection 以 error 傳給主站', () => {
    const event = Object.assign(new Event('unhandledrejection'), { reason: 'nope' });

    inject();
    dispatchEvent(event);

    expect(postMessage).toHaveBeenCalledWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: 'Uncaught (in promise) nope' },
      PARENT_ORIGIN,
    );
  });

  it('以 DOM Event reject 的 Promise（例如 img.onerror = reject）顯示事件的種類', () => {
    const event = Object.assign(new Event('unhandledrejection'), { reason: new Event('error') });

    inject();
    dispatchEvent(event);

    expect(postMessage).toHaveBeenCalledWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: 'Uncaught (in promise) Event {type: "error"}' },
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

  it.each([
    [
      '已撤銷的 Proxy',
      () => {
        const { proxy, revoke } = Proxy.revocable({}, {});

        revoke();

        return proxy;
      },
    ],
    [
      '讀取未知屬性就丟錯的 Proxy',
      () =>
        new Proxy(
          {},
          {
            get() {
              throw new Error('unknown property');
            },
          },
        ),
    ],
    ['沒有原型的函式', () => Object.setPrototypeOf(() => 1, null) as unknown],
  ])('%s不會讓 console 丟錯：照常印出，並以固定文字傳給主站', (_name, createValue) => {
    const value = createValue();
    const original = vi.fn();

    console.log = original;
    inject();

    expect(() => console.log(value)).not.toThrow();
    expect(original).toHaveBeenCalledOnce();
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'log', message: '[unprintable]' }),
      PARENT_ORIGIN,
    );
  });

  it('以沒有原型的物件 reject 的 Promise 照常回報', () => {
    const reason = Object.assign(Object.create(null) as Record<string, unknown>, { n: 1n });
    const event = Object.assign(new Event('unhandledrejection'), { reason });

    inject();

    expect(() => dispatchEvent(event)).not.toThrow();
    expect(postMessage).toHaveBeenCalledWith(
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

  it('DOM Event 顯示建構子名稱與事件種類，不會只剩 isTrusted', () => {
    inject();
    console.log(new MouseEvent('click'), { event: new CustomEvent('<b>') });

    const [{ html }] = postMessage.mock.calls[0];

    expect(html).toContain('<span class="def">MouseEvent {type: "click"}</span>');
    expect(html).toContain('<span class="def">CustomEvent {type: "&lt;b&gt;"}</span>');
    expect(html).not.toContain('isTrusted');
  });

  it('Vue 在事件上加的欄位不影響顯示', () => {
    inject();
    console.log(
      Object.assign(new MouseEvent('click'), { _vts: 1, _stopped: true, stopImmediatePropagation: () => {} }),
    );

    const [{ html }] = postMessage.mock.calls[0];

    expect(html).toBe('<span class="def">MouseEvent {type: "click"}</span>');
  });

  it('帶有自訂欄位的 Event 照常展開，欄位不會遺失', () => {
    inject();
    console.log(Object.assign(new Event('cart'), { total: 7 }));

    const [{ html }] = postMessage.mock.calls[0];

    expect(html).toContain('<span class="key">total:</span> <span class="number">7</span>');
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

  describe('回報頁面出過錯', () => {
    const CRASH_REPORT = { source: PREVIEW_BRIDGE_SOURCE, type: 'crash', message: '' };

    it.each([
      [
        'Vue 熱更新失敗',
        () => {
          console.warn('[HMR] Something went wrong during Vue component hot-reload. Full reload required.');
        },
      ],
      ['未捕捉的錯誤', () => dispatchEvent(new ErrorEvent('error', { message: 'boom' }))],
      ['未處理的 rejection', () => dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'boom' }))],
    ])('%s時回報主站', (_, fail) => {
      inject();
      fail();

      expect(postMessage).toHaveBeenCalledWith(CRASH_REPORT, PARENT_ORIGIN);
      expect(isPreviewCrashReport(CRASH_REPORT)).toBe(true);
    });

    it('一般的警告與錯誤訊息不算', () => {
      inject();
      console.warn('careful');
      console.error(new Error('handled'));

      expect(postMessage).not.toHaveBeenCalledWith(CRASH_REPORT, PARENT_ORIGIN);
    });

    it('格式不符的資料不是回報', () => {
      expect(isPreviewCrashReport({ type: 'crash' })).toBe(false);
      expect(isPreviewCrashReport({ source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: '' })).toBe(false);
      expect(isPreviewCrashReport(null)).toBe(false);
    });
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

    it.each([
      ['{a:1}', '{"a":1}'],
      ['  { a: 1, b: { c: 2 } }', '{"a":1,"b":{"c":2}}'],
      ['{}', '{}'],
      ['{ a: 1 } // 註解', '{"a":1}'],
      ['{ a: 1, b: 2 } ;', '{"a":1,"b":2}'],
    ])('以 { 開頭的物件 %s 當成物件，而不是程式區塊', (command, message) => {
      inject();
      receiveFromHost(createPreviewBridgeCommand(command));

      expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'log', message }), PARENT_ORIGIN);
    });

    it.each([
      ['{ let x = 1; x + 1 }', '2'],
      ['{ a: 1 }; 5', '5'],
    ])('以 { 開頭但不是物件的 %s 照程式區塊執行', (command, message) => {
      inject();
      receiveFromHost(createPreviewBridgeCommand(command));

      expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'log', message }), PARENT_ORIGIN);
    });

    it('以 { 開頭的指令只執行一次', () => {
      const count = vi.fn(() => 1);

      vi.stubGlobal('count', count);
      inject();
      receiveFromHost(createPreviewBridgeCommand('{ a: count() }'));

      expect(count).toHaveBeenCalledOnce();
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

    inject({ embedded: false, keepLoadReport: true });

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
