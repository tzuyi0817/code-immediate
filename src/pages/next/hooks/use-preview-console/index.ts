import { computed, onBeforeUnmount, onMounted, shallowRef, toValue, type MaybeRefOrGetter } from 'vue';
import {
  createPreviewBridgeCommand,
  isPreviewCrashReport,
  isPreviewLoadReport,
  isPreviewStaleReport,
  parsePreviewBridgeMessage,
  sanitizeConsoleHtml,
  type PreviewBridgeMessage,
} from '@/utils/preview-bridge';
import type { ConsoleMessage } from '@/components/common';

interface UsePreviewConsoleOptions {
  /** 預覽的 iframe；只接受它送來的訊息，指令也只送給它 */
  frame: MaybeRefOrGetter<HTMLIFrameElement | null>;
  /** 預覽的網址；它的來源就是訊息該有的來源 */
  previewUrl: MaybeRefOrGetter<string | null>;
  /** 預覽頁回報自己出過錯時呼叫 */
  onCrash?: () => void;
  /** 預覽頁回報新的頁面開始載入時呼叫 */
  onLoad?: () => void;
  /** 預覽頁回報熱更新接不上、需要重新載入時呼叫 */
  onStale?: () => void;
}

/** 保留的訊息數量上限；預覽頁在迴圈裡狂印時，主站不會跟著被拖垮 */
export const MAX_CONSOLE_MESSAGES = 1000;

/**
 * /next 的 Console 訊息來源：接收預覽頁橋接腳本以 postMessage 傳回的 console 與錯誤，
 * 並把 Console 面板輸入的指令送進預覽頁執行。
 *
 * 預覽頁跑的是使用者的程式，與主站不同源：訊息要同時符合「來自預覽 iframe 的視窗」與
 * 「來源是預覽網址」才接受，內容的 HTML 也先消毒。
 *
 * 收到的訊息先存著，每個畫格才整批更新一次：預覽頁在迴圈裡印幾千則時，
 * 主站只重繪一次，而不是每則各一次。
 */
export function usePreviewConsole({ frame, previewUrl, onCrash, onLoad, onStale }: UsePreviewConsoleOptions) {
  const messages = shallowRef<ConsoleMessage[]>([]);
  /** 這個畫格內收到、還沒顯示的訊息；每則訊息都會經過這裡，所以就地增減而不是每次複製 */
  let pending: PreviewBridgeMessage[] = [];
  let frameId: number | null = null;

  const previewOrigin = computed(() => {
    const url = toValue(previewUrl);

    return url && URL.canParse(url) ? new URL(url).origin : null;
  });

  function getTarget() {
    return toValue(frame)?.contentWindow ?? null;
  }

  function receiveMessage(event: MessageEvent<unknown>) {
    const target = getTarget();

    if (!target || event.source !== target || event.origin !== previewOrigin.value) return;

    if (isPreviewCrashReport(event.data)) {
      onCrash?.();

      return;
    }

    if (isPreviewLoadReport(event.data)) {
      onLoad?.();

      return;
    }

    if (isPreviewStaleReport(event.data)) {
      onStale?.();

      return;
    }

    const message = parsePreviewBridgeMessage(event.data);

    if (!message) return;

    pending.push(message);

    // 分頁在背景時畫格不會來，這裡也要守住上限；被擠掉的訊息連消毒都省了
    if (pending.length > MAX_CONSOLE_MESSAGES) pending.shift();

    frameId ??= requestAnimationFrame(flush);
  }

  /** 附了上色 HTML 的先消毒；沒附的（指令原文、未捕捉的錯誤）以純文字呈現 */
  function toConsoleMessage({ type, message: text, html }: PreviewBridgeMessage): ConsoleMessage {
    return html === undefined ? { type, text } : { type, html: sanitizeConsoleHtml(html) };
  }

  function flush() {
    const entries = pending.map(toConsoleMessage);

    frameId = null;
    pending = [];
    messages.value = [...messages.value, ...entries].slice(-MAX_CONSOLE_MESSAGES);
  }

  function dropPending() {
    if (frameId !== null) cancelAnimationFrame(frameId);

    frameId = null;
    pending = [];
  }

  /** 在預覽頁裡執行一段指令；結果會以訊息傳回來 */
  function sendCommand(value: string) {
    const target = getTarget();

    if (!value || !target || !previewOrigin.value) return;

    // 指定目標來源：iframe 若被導到別的網站，指令不會送過去
    target.postMessage(createPreviewBridgeCommand(value), previewOrigin.value);
  }

  function clear() {
    dropPending();
    messages.value = [];
  }

  onMounted(() => addEventListener('message', receiveMessage));
  onBeforeUnmount(() => {
    removeEventListener('message', receiveMessage);
    dropPending();
  });

  return { messages, sendCommand, clear };
}
