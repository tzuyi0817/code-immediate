import { computed, onUnmounted, ref, shallowRef, toValue, type MaybeRefOrGetter } from 'vue';
import { toError } from '@/utils/to-error';
import { bootWebContainer, resetWebContainer } from './boot';
import type { FileSystemTree, WebContainer } from '@webcontainer/api';

export type WebContainerStatus = 'idle' | 'booting' | 'mounting' | 'starting' | 'ready' | 'stopped' | 'error';

interface UseWebContainerOptions {
  /** 開機後要寫入工作目錄的專案檔案；每次 start 時才取值，重新開機會拿到當下的內容 */
  files: MaybeRefOrGetter<FileSystemTree>;
  /**
   * 平台啟動的 dev server 固定使用的 port。只有這個 port 上的 server 會成為預覽，
   * 使用者在終端機自己開的其他 server 開關都與預覽無關。
   */
  previewPort: number;
  /**
   * 注入每個預覽頁的腳本（例如 Console 橋接）。由 WebContainer 加進預覽的 HTML 回應，
   * 不論 server 是怎麼啟動的都會帶著它；設定失敗不影響開機，只是預覽頁沒有這段腳本。
   */
  previewScript?: string;
}

export const LOCKFILE_PATH = 'pnpm-lock.yaml';

/**
 * 把一份專案放進 WebContainer：開機 → 寫入檔案，之後由 `webContainer` 提供可以啟動行程的實例。
 *
 * 安裝依賴與啟動 dev server 不在這裡做：指令是打進終端機的 shell 裡跑的（見 useTerminal），
 * 輸出才會和使用者自己下的指令在同一個畫面。代價是這裡拿不到行程的結束碼，
 * 只能從 WebContainer 的事件得知結果：`server-ready` 代表 dev server 起來了，預覽的 port 關閉代表它停了；
 * 安裝失敗不會有事件，狀態會停在 starting，原因要看終端機。
 *
 * 預覽網址是 `*.webcontainer.io` 之類的獨立來源，與主站不同源：
 * 父頁面無法直接存取 iframe 的 `contentWindow`，之後的 Console 橋接只能走 `postMessage`。
 */
export function useWebContainer({ files, previewPort, previewScript }: UseWebContainerOptions) {
  const status = ref<WebContainerStatus>('idle');
  const previewUrl = ref<string | null>(null);
  const error = ref<Error | null>(null);
  /** dev server 就緒後讀回的 lockfile 內容；這時安裝一定已經完成 */
  const lockfile = ref<string | null>(null);
  /** 專案檔案已寫入、可以啟動行程（例如終端機的 shell）的實例；開機前、失敗後與重新開機期間為 null */
  const webContainer = shallowRef<WebContainer | null>(null);
  /** 每次 start 遞增；卸載或重新開始後，舊流程殘留的回呼據此判斷自己已過期 */
  let runId = 0;

  /** 專案檔案已寫入後可以存取的檔案系統 */
  const fileSystem = computed(() => webContainer.value?.fs ?? null);

  function fail(reason: unknown) {
    status.value = 'error';
    error.value = toError(reason);
    previewUrl.value = null;
    webContainer.value = null;
    resetWebContainer();
  }

  async function start() {
    if (status.value !== 'idle' && status.value !== 'error') return;

    const currentRun = ++runId;
    const isCurrent = () => currentRun === runId;
    /** 過期的流程以例外中止，由 catch 統一忽略 */
    const guard = <T>(value: T) => {
      if (!isCurrent()) throw new Error('stale run');

      return value;
    };
    status.value = 'booting';
    previewUrl.value = null;
    error.value = null;
    lockfile.value = null;
    webContainer.value = null;

    try {
      const container = guard(await bootWebContainer());

      container.on('server-ready', (port, url) => {
        if (!isCurrent() || port !== previewPort) return;

        previewUrl.value = url;
        status.value = 'ready';

        // 沒有 lockfile（例如使用者跳過安裝直接開 server）不算錯，維持 null 即可
        container.fs
          .readFile(LOCKFILE_PATH, 'utf8')
          .then(content => {
            if (isCurrent()) lockfile.value = content;
          })
          .catch(() => {});
      });

      // dev server 被停掉（例如在終端機按 Ctrl+C）；重新啟動時會再收到 server-ready
      container.on('port', (port, type) => {
        // 預覽還沒就緒（或已經停了）時的關閉不代表 dev server 被停掉
        if (!isCurrent() || type !== 'close' || port !== previewPort || status.value !== 'ready') return;

        previewUrl.value = null;
        status.value = 'stopped';
      });

      container.on('error', ({ message }) => {
        if (isCurrent()) fail(new Error(message));
      });

      if (previewScript) {
        guard(await container.setPreviewScript(previewScript).catch(() => {}));
      }

      status.value = 'mounting';
      guard(await container.mount(toValue(files)));
      webContainer.value = container;
      status.value = 'starting';
    } catch (error_) {
      if (isCurrent()) fail(error_);
    }
  }

  /**
   * 關閉目前的實例後重新走一次完整流程，不論現在進行到哪一步。
   * 整個專案被換掉（例如切換樣板）時使用：依賴不同了，只同步檔案不夠，必須重新安裝。
   */
  function restart() {
    // 先讓進行中的那一輪過期，它殘留的回呼才不會把關閉實例誤判成失敗
    runId += 1;
    resetWebContainer();
    status.value = 'idle';

    return start();
  }

  onUnmounted(() => {
    runId += 1;
    resetWebContainer();
  });

  return { status, previewUrl, error, lockfile, fileSystem, webContainer, start, restart };
}
