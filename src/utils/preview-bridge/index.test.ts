import {
  createPreviewBridgeScript,
  parsePreviewBridgeMessage,
  PREVIEW_BRIDGE_SOURCE,
  PREVIEW_COMMAND,
  PREVIEW_PORT,
  sanitizeConsoleHtml,
} from '.';

const PARENT_ORIGIN = 'https://code-immediate.test';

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

  it.each(['style="position:fixed"', 'onclick="alert(1)"', 'data-testid="boot-status"', 'aria-label="別的內容"'])(
    '移除 class 以外的屬性：%s',
    attribute => {
      expect(sanitizeConsoleHtml(`<span class="string" ${attribute}>x</span>`)).toBe('<span class="string">x</span>');
    },
  );

  it('不在上色名單裡的 class 不保留，預覽頁不能借用主站的樣式蓋住畫面', () => {
    expect(sanitizeConsoleHtml('<span class="fixed inset-0 z-50">x</span>')).toBe('<span>x</span>');
    expect(sanitizeConsoleHtml('<span class="string fixed">x</span>')).toBe('<span>x</span>');
  });
});
