import { onUnmounted, watch, type WatchSource } from 'vue';
import { toError } from '@/utils/to-error';
import { useXterm } from '../use-xterm';
import type { WebContainer, WebContainerProcess } from '@webcontainer/api';

interface UseTerminalOptions {
  /** 專案檔案已寫入、可以啟動行程的 WebContainer；開機前、失敗後與重新開機期間為 null */
  container: WatchSource<WebContainer | null>;
  /**
   * 每個 WebContainer 實例的第一個 shell 啟動後，替使用者輸入並執行的指令（例如安裝依賴並啟動 dev server）。
   * 只執行一次：使用者把 shell 關掉重開時不會再跑，否則會和他手上的操作搶終端機。
   */
  startupCommand?: string;
}

/** WebContainer 內建的 shell */
const SHELL_COMMAND = 'jsh';
/** 終端機裡按下 Enter 送出的字元 */
const ENTER = '\r';

/**
 * 互動式終端機：把 xterm 接上 WebContainer 裡的 shell 行程。
 *
 * shell 跟著 WebContainer 的實例走：實例換了（重新開機）就結束舊的、清空畫面再開新的；
 * shell 自己結束（使用者輸入 `exit`）時再開一個，終端機不會停在沒有行程的狀態。
 *
 * 平台要跑的指令（`startupCommand`）也是打進這個 shell，而不是另外啟動行程：
 * 輸出和使用者自己下的指令在同一個畫面，使用者可以用 Ctrl+C 中斷、再自己重跑。
 */
export function useTerminal({ container: source, startupCommand }: UseTerminalOptions) {
  const { terminal, mount: mountTerminal } = useXterm();
  let container: WebContainer | null = null;
  let shell: WebContainerProcess | null = null;
  let input: WritableStreamDefaultWriter<string> | null = null;
  let isMounted = false;
  /** 目前這個 WebContainer 實例還欠一次 startupCommand */
  let isStartupPending = false;
  /** 每次開關 shell 遞增；舊 shell 殘留的回呼據此判斷自己已過期 */
  let sessionId = 0;

  function getSize() {
    return { cols: terminal.cols, rows: terminal.rows };
  }

  function stopShell() {
    sessionId += 1;
    shell?.kill();
    shell = null;
    input = null;
  }

  async function startShell() {
    stopShell();

    // 還沒掛到畫面上時量不到大小，等 mount 再啟動
    if (!container || !isMounted) return;

    const session = sessionId;
    const isCurrent = () => session === sessionId;

    try {
      const process = await container.spawn(SHELL_COMMAND, [], { terminal: getSize() });

      if (!isCurrent()) {
        process.kill();

        return;
      }

      shell = process;
      input = process.input.getWriter();
      // 啟動期間終端機的大小可能已經變了
      process.resize(getSize());

      if (isStartupPending && startupCommand) {
        isStartupPending = false;
        input.write(`${startupCommand}${ENTER}`).catch(() => {});
      }

      const screen = new WritableStream<string>({
        write(chunk) {
          if (isCurrent()) terminal.write(chunk);
        },
      });

      process.output.pipeTo(screen).catch(() => {});
      process.exit
        .then(() => {
          if (isCurrent()) startShell();
        })
        .catch(() => {});
    } catch (error) {
      if (isCurrent()) {
        terminal.writeln(`Failed to start the shell: ${toError(error).message}`);
      }
    }
  }

  /** 把終端機畫到指定的元素上，量得到大小之後啟動 shell */
  function mount(element: HTMLElement) {
    mountTerminal(element);
    isMounted = true;
    startShell();
  }

  terminal.onData(data => {
    input?.write(data).catch(() => {});
  });
  terminal.onResize(size => shell?.resize(size));

  watch(
    source,
    nextContainer => {
      container = nextContainer;
      isStartupPending = nextContainer !== null;
      terminal.reset();
      startShell();
    },
    { immediate: true },
  );

  onUnmounted(stopShell);

  return { mount };
}
