/* eslint-disable no-console -- 測試的對象就是被接管的 console */
import { PARENT_ORIGIN, setupPreviewBridge, withPageGlobal } from '@/test-utils/preview-bridge';
import { PREVIEW_BRIDGE_LEVELS, PREVIEW_BRIDGE_SOURCE } from '..';

describe('預覽頁內的橋接腳本：Console 內容的呈現', () => {
  const { inject, postMessage } = setupPreviewBridge();

  it('Vite client 例行的連線與 HMR 訊息不傳給主站，但照常印在預覽頁自己的 console', () => {
    const original = console.debug;
    const originalLog = console.log;

    inject();
    // 直接寫成一個字串的（connecting、connected、css hot updated）
    console.debug('[vite] connecting...');
    console.debug('[vite] css hot updated: /src/style.css');
    // 經 HMR logger 印的：`console.debug("[vite]", ...msg)`，前綴是獨立的第一個參數
    console.debug('[vite]', 'hot updated: /src/main.ts');
    // Vite 重啟時的斷線訊息是以 console.log 印的
    console.log('[vite] server connection lost. Polling for restart...');

    expect(postMessage).not.toHaveBeenCalled();
    expect(original).toHaveBeenCalledTimes(3);
    expect(originalLog).toHaveBeenCalledTimes(1);
  });

  it('Vite 的錯誤與使用者自己的 debug 照常傳給主站', () => {
    inject();
    console.error('[vite] Internal Server Error');
    console.debug('[vite]-like but mine', 1);
    console.log('[vite] mine');
    console.debug('my debug');

    expect(postMessage.mock.calls.map(([data]: unknown[]) => data)).toEqual([
      expect.objectContaining({ type: 'error', message: '[vite] Internal Server Error' }),
      expect.objectContaining({ type: 'debug', message: '[vite]-like but mine 1' }),
      expect.objectContaining({ type: 'log', message: '[vite] mine' }),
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

  it.each(['Error', 'Event', 'Element'])('頁面自己宣告了全域的 %s 時，內容照常呈現', name => {
    const values = [{ n: 1 }, [1, 2], new MouseEvent('click'), new Error('boom'), document.createElement('p')];

    inject();
    console.log(...values);
    withPageGlobal(name, () => console.log(...values));

    const [[expected], [actual]] = postMessage.mock.calls;

    expect(expected.message).not.toContain('[unprintable]');
    expect(actual).toEqual(expected);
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

  it('傳送失敗（例如內容無法複製）時不影響預覽頁自己的 console', () => {
    const original = console.log;

    postMessage.mockImplementation(() => {
      throw new Error('DataCloneError');
    });
    inject();

    expect(() => console.log('hello')).not.toThrow();
    expect(original).toHaveBeenCalledExactlyOnceWith('hello');
  });
});
