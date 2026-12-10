import { OAUTH_CHANNEL, parseOAuthResult, relayOAuthCallback, waitForOAuthResult } from '.';

const CALLBACK_SEARCH = '?token=jwt-token&id=42&account=octocat';

function listen() {
  const channel = new BroadcastChannel(OAUTH_CHANNEL);
  const received = vi.fn();

  channel.addEventListener('message', event => received(event.data));

  return { received, close: () => channel.close() };
}

describe('parseOAuthResult', () => {
  it('回呼網址帶有 token 與 account 時，解析出登入結果', () => {
    expect(parseOAuthResult(CALLBACK_SEARCH)).toEqual({ token: 'jwt-token', account: 'octocat' });
  });

  it.each(['', '?token=jwt-token', '?account=octocat', '?token=&account=octocat'])(
    '缺少必要參數（%s）時回傳 null',
    search => {
      expect(parseOAuthResult(search)).toBeNull();
    },
  );
});

describe('relayOAuthCallback', () => {
  it('在沒有 opener 的回呼視窗中，廣播登入結果並關閉視窗', async () => {
    const listener = listen();
    const close = vi.fn();

    const isRelayed = relayOAuthCallback({ search: CALLBACK_SEARCH, opener: null, close });

    expect(isRelayed).toBe(true);
    await vi.waitFor(() => {
      expect(listener.received).toHaveBeenCalledExactlyOnceWith({
        type: 'oauth-result',
        token: 'jwt-token',
        account: 'octocat',
      });
    });
    expect(close).toHaveBeenCalledTimes(1);
    listener.close();
  });

  it('仍有 opener 時不介入，交給舊流程由開啟者讀取網址', () => {
    const close = vi.fn();

    const isRelayed = relayOAuthCallback({ search: CALLBACK_SEARCH, opener: {}, close });

    expect(isRelayed).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  it('不是回呼網址時不介入', () => {
    const close = vi.fn();

    expect(relayOAuthCallback({ search: '?foo=bar', opener: null, close })).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });
});

describe('waitForOAuthResult', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('收到回呼視窗的廣播後，回傳登入結果', async () => {
    const result = waitForOAuthResult();

    relayOAuthCallback({ search: CALLBACK_SEARCH, opener: null, close: vi.fn() });

    await expect(result).resolves.toEqual({ token: 'jwt-token', account: 'octocat' });
  });

  it('忽略格式不符的訊息', async () => {
    const result = waitForOAuthResult();
    const channel = new BroadcastChannel(OAUTH_CHANNEL);

    channel.postMessage({ type: 'oauth-result', token: 123 });
    channel.postMessage('noise');
    relayOAuthCallback({ search: CALLBACK_SEARCH, opener: null, close: vi.fn() });

    await expect(result).resolves.toEqual({ token: 'jwt-token', account: 'octocat' });
    channel.close();
  });

  it('逾時仍未收到結果時拒絕', async () => {
    vi.useFakeTimers();

    const result = waitForOAuthResult({ timeout: 1000 });
    const assertion = expect(result).rejects.toThrow('timed out');

    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });
});
