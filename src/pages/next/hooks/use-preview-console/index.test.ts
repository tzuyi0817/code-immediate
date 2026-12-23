import { ref } from 'vue';
import { createPreviewBridgeMessage as bridgeMessage } from '@/test-utils/mocks/preview-bridge';
import { mountComposable } from '@/test-utils/mount-composable';
import { createPreviewBridgeCommand } from '@/utils/preview-bridge';
import { MAX_CONSOLE_MESSAGES, usePreviewConsole } from '.';

const PREVIEW_URL = 'https://abc--5173--local.webcontainer.io/';
const PREVIEW_ORIGIN = 'https://abc--5173--local.webcontainer.io';

function setup({ url = PREVIEW_URL as string | null } = {}) {
  const frame = document.createElement('iframe');

  document.body.append(frame);

  const target = frame.contentWindow;

  if (!target) throw new Error('iframe 沒有 contentWindow');

  const postMessage = vi.spyOn(target, 'postMessage').mockImplementation(() => {});
  const previewUrl = ref(url);
  const onCrash = vi.fn();
  const onLoad = vi.fn();
  const onStale = vi.fn();
  const { result, app } = mountComposable(() =>
    usePreviewConsole({ frame: () => frame, previewUrl, onCrash, onLoad, onStale }),
  );

  /** 模擬預覽頁以 postMessage 傳來的訊息；預設來自預覽 iframe 自己 */
  function receive(
    data: unknown,
    { origin = PREVIEW_ORIGIN, source = target }: { origin?: string; source?: MessageEventSource | null } = {},
  ) {
    dispatchEvent(new MessageEvent('message', { data, origin, source }));
  }

  return { ...result, app, frame, target, postMessage, previewUrl, onCrash, onLoad, onStale, receive };
}

/** 訊息每個畫格才整批更新一次；測試以假的畫格推進 */
function nextFrame() {
  vi.advanceTimersToNextFrame();
}

describe('usePreviewConsole', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('預覽 iframe 傳來的橋接訊息依序成為 Console 的訊息', () => {
    const { messages, receive } = setup();

    receive(bridgeMessage('log', 'hello', '<span class="string">hello</span>'));
    receive(bridgeMessage('error', 'boom'));
    nextFrame();

    expect(messages.value).toEqual([
      { type: 'log', html: '<span class="string">hello</span>' },
      { type: 'error', text: 'boom' },
    ]);
  });

  it('訊息的 HTML 先經過消毒', () => {
    const { messages, receive } = setup();

    receive(bridgeMessage('log', 'x', '<img src=x onerror=alert(1)><span class="number" onclick="alert(1)">1</span>'));
    nextFrame();

    expect(messages.value).toEqual([{ type: 'log', html: '<span class="number">1</span>' }]);
  });

  it('沒有附 HTML 的訊息（指令原文、未捕捉的錯誤）以純文字呈現', () => {
    const { messages, receive } = setup();

    receive(bridgeMessage('echo', '<b>a</b> < b'));
    nextFrame();

    expect(messages.value).toEqual([{ type: 'echo', text: '<b>a</b> < b' }]);
  });

  it('echo 附了 HTML 也一樣先消毒', () => {
    const { messages, receive } = setup();

    receive(bridgeMessage('echo', 'x', '<img src=x onerror=alert(1)>x'));
    nextFrame();

    expect(messages.value).toEqual([{ type: 'echo', html: 'x' }]);
  });

  it('不是預覽 iframe 送來的訊息不接受', () => {
    const { messages, receive } = setup();
    const other = document.createElement('iframe');

    document.body.append(other);
    receive(bridgeMessage('log', 'from another frame'), { source: other.contentWindow });
    receive(bridgeMessage('log', 'from this window'), { source: parent });
    receive(bridgeMessage('log', 'no source'), { source: null });
    nextFrame();

    expect(messages.value).toEqual([]);
  });

  it('來源與預覽網址不同的訊息不接受（iframe 被導到別的網站）', () => {
    const { messages, receive } = setup();

    receive(bridgeMessage('log', 'navigated away'), { origin: 'https://evil.test' });
    nextFrame();

    expect(messages.value).toEqual([]);
  });

  it('預覽還沒有網址時不接受任何訊息', () => {
    const { messages, receive } = setup({ url: null });

    receive(bridgeMessage('log', 'too early'), { origin: 'null' });
    nextFrame();

    expect(messages.value).toEqual([]);
  });

  it('格式不符的訊息（預覽頁自己的 postMessage）不接受', () => {
    const { messages, receive } = setup();

    receive({ type: 'log', html: 'no source' });
    receive('plain text');
    nextFrame();

    expect(messages.value).toEqual([]);
  });

  it('訊息超過上限時丟掉最舊的', () => {
    const { messages, receive } = setup();

    for (let index = 0; index <= MAX_CONSOLE_MESSAGES; index++) {
      receive(bridgeMessage('log', String(index)));
    }
    nextFrame();

    expect(messages.value).toHaveLength(MAX_CONSOLE_MESSAGES);
    expect(messages.value[0]).toEqual({ type: 'log', text: '1' });
    expect(messages.value.at(-1)).toEqual({ type: 'log', text: String(MAX_CONSOLE_MESSAGES) });
  });

  it('同一個畫格內收到的訊息到下個畫格才一次更新', () => {
    const { messages, receive } = setup();
    const initial = messages.value;

    receive(bridgeMessage('log', 'first'));
    receive(bridgeMessage('log', 'second'));

    expect(messages.value).toBe(initial);

    nextFrame();

    expect(messages.value).toEqual([
      { type: 'log', text: 'first' },
      { type: 'log', text: 'second' },
    ]);
  });

  it('預覽頁回報出過錯時通知呼叫端，不顯示成訊息；其他視窗送來的不算', () => {
    const { messages, onCrash, receive } = setup();

    receive(bridgeMessage('crash', ''), { origin: 'https://evil.test' });
    receive(bridgeMessage('crash', ''), { source: parent });

    expect(onCrash).not.toHaveBeenCalled();

    receive(bridgeMessage('crash', ''));
    nextFrame();

    expect(onCrash).toHaveBeenCalledOnce();
    expect(messages.value).toEqual([]);
  });

  it('預覽頁回報新的頁面載入時通知呼叫端，不顯示成訊息；其他視窗送來的不算', () => {
    const { messages, onCrash, onLoad, receive } = setup();

    receive(bridgeMessage('load', ''), { origin: 'https://evil.test' });
    receive(bridgeMessage('load', ''), { source: parent });

    expect(onLoad).not.toHaveBeenCalled();

    receive(bridgeMessage('load', ''));
    nextFrame();

    expect(onLoad).toHaveBeenCalledOnce();
    expect(onCrash).not.toHaveBeenCalled();
    expect(messages.value).toEqual([]);
  });

  it('預覽頁回報需要重新載入時通知呼叫端，不顯示成訊息；其他視窗送來的不算', () => {
    const { messages, onStale, receive } = setup();

    receive(bridgeMessage('stale', ''), { source: parent });

    expect(onStale).not.toHaveBeenCalled();

    receive(bridgeMessage('stale', ''));
    nextFrame();

    expect(onStale).toHaveBeenCalledOnce();
    expect(messages.value).toEqual([]);
  });

  it('clear 連還沒顯示的訊息一起丟掉', () => {
    const { messages, receive, clear } = setup();

    receive(bridgeMessage('log', 'pending'));
    clear();
    nextFrame();

    expect(messages.value).toEqual([]);
  });

  it('clear 清空訊息', () => {
    const { messages, receive, clear } = setup();

    receive(bridgeMessage('log', 'hello'));
    nextFrame();
    clear();

    expect(messages.value).toEqual([]);
  });

  it('sendCommand 把指令只送給預覽的來源', () => {
    const { sendCommand, postMessage } = setup();

    sendCommand('1 + 2');

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(createPreviewBridgeCommand('1 + 2'), PREVIEW_ORIGIN);
  });

  it('空的指令、或預覽還沒有網址時不送出', () => {
    const { sendCommand, postMessage, previewUrl } = setup();

    sendCommand('');
    previewUrl.value = null;
    sendCommand('1 + 2');

    expect(postMessage).not.toHaveBeenCalled();
  });

  it('卸載時丟掉還沒顯示的訊息', () => {
    const { messages, receive, app } = setup();

    receive(bridgeMessage('log', 'pending'));
    app.unmount();
    nextFrame();

    expect(messages.value).toEqual([]);
  });

  it('卸載後不再接收訊息', () => {
    const { messages, receive, app } = setup();

    app.unmount();
    receive(bridgeMessage('log', 'late'));
    nextFrame();

    expect(messages.value).toEqual([]);
  });
});
