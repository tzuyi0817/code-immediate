import { computed, onUnmounted, ref, shallowRef, toValue, type MaybeRefOrGetter } from 'vue';
import { toError } from '@/utils/to-error';
import { bootWebContainer, resetWebContainer } from './boot';
import type { FileSystemTree, WebContainer } from '@webcontainer/api';

export type WebContainerStatus = 'idle' | 'booting' | 'mounting' | 'installing' | 'starting' | 'ready' | 'error';

interface UseWebContainerOptions {
  /** 開機後要寫入工作目錄的專案檔案；每次 start 時才取值，重新開機會拿到當下的內容 */
  files: MaybeRefOrGetter<FileSystemTree>;
}

export const LOCKFILE_PATH = 'pnpm-lock.yaml';
/** 輸出只供原型顯示進度（正式的終端機在第三期），保留最後這麼多段即可 */
const MAX_OUTPUT_CHUNKS = 200;

/**
 * 在 WebContainer 內把一份專案跑起來：開機 → 寫入檔案 → pnpm install → pnpm dev，
 * dev server 就緒後由 `previewUrl` 提供預覽網址。
 *
 * 預覽網址是 `*.webcontainer.io` 之類的獨立來源，與主站不同源：
 * 父頁面無法直接存取 iframe 的 `contentWindow`，之後的 Console 橋接只能走 `postMessage`。
 */
export function useWebContainer({ files }: UseWebContainerOptions) {
  const status = ref<WebContainerStatus>('idle');
  const previewUrl = ref<string | null>(null);
  const error = ref<Error | null>(null);
  const output = ref<readonly string[]>([]);
  /** 安裝後讀回的 lockfile 內容；用來確認 pnpm 在 WebContainer 內能正常寫出並讀回 */
  const lockfile = ref<string | null>(null);
  /** 專案檔案已寫入、可以啟動行程（例如終端機的 shell）的實例；開機前、失敗後與重新開機期間為 null */
  const webContainer = shallowRef<WebContainer | null>(null);
  /** 每次 start 遞增；卸載或重新開始後，舊流程殘留的回呼據此判斷自己已過期 */
  let runId = 0;

  /** 專案檔案已寫入後可以存取的檔案系統 */
  const fileSystem = computed(() => webContainer.value?.fs ?? null);

  function appendOutput(chunk: string) {
    output.value = [...output.value, chunk].slice(-MAX_OUTPUT_CHUNKS);
  }

  function fail(reason: unknown) {
    status.value = 'error';
    error.value = toError(reason);
    webContainer.value = null;
    resetWebContainer();
  }

  async function run(container: WebContainer, isCurrent: () => boolean, args: string[]) {
    const process = await container.spawn('pnpm', args);
    const sink = new WritableStream<string>({
      write(chunk) {
        if (isCurrent()) appendOutput(chunk);
      },
    });

    process.output.pipeTo(sink).catch(() => {});

    return process;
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
    output.value = [];
    lockfile.value = null;
    webContainer.value = null;

    try {
      const container = guard(await bootWebContainer());

      container.on('server-ready', (_port, url) => {
        if (!isCurrent()) return;

        previewUrl.value = url;
        status.value = 'ready';
      });

      container.on('error', ({ message }) => {
        if (isCurrent()) fail(new Error(message));
      });

      status.value = 'mounting';
      guard(await container.mount(toValue(files)));
      webContainer.value = container;

      status.value = 'installing';
      const install = guard(await run(container, isCurrent, ['install']));
      const installCode = guard(await install.exit);

      if (installCode !== 0) throw new Error(`pnpm install 失敗（exit code ${installCode}）`);

      lockfile.value = guard(await container.fs.readFile(LOCKFILE_PATH, 'utf8'));

      status.value = 'starting';
      const devServer = guard(await run(container, isCurrent, ['dev']));

      devServer.exit
        .then(code => {
          if (isCurrent()) {
            fail(new Error(`dev server 已結束（exit code ${code}）`));
          }
        })
        .catch(() => {});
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

  return { status, previewUrl, error, output, lockfile, fileSystem, webContainer, start, restart };
}
