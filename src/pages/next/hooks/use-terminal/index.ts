import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { onUnmounted, watch, type WatchSource } from 'vue';
import { toError } from '@/utils/to-error';
import { TERMINAL_THEME } from './theme';
import type { WebContainer, WebContainerProcess } from '@webcontainer/api';

interface UseTerminalOptions {
  /** 專案檔案已寫入、可以啟動行程的 WebContainer；開機前、失敗後與重新開機期間為 null */
  container: WatchSource<WebContainer | null>;
}

/** WebContainer 內建的 shell */
const SHELL_COMMAND = 'jsh';
const TERMINAL_OPTIONS = {
  fontSize: 13,
  fontFamily: 'Menlo, Monaco, "Courier New", monospace',
  theme: TERMINAL_THEME,
  /** 程式自己指定的顏色（256 色、true color）不在色盤內，對比不足時由 xterm 自動調亮 */
  minimumContrastRatio: 4.5,
};

/**
 * 互動式終端機：把 xterm 接上 WebContainer 裡的 shell 行程。
 *
 * shell 跟著 WebContainer 的實例走：實例換了（重新開機）就結束舊的、清空畫面再開新的；
 * shell 自己結束（使用者輸入 `exit`）時再開一個，終端機不會停在沒有行程的狀態。
 */
export function useTerminal({ container: source }: UseTerminalOptions) {
  const terminal = new Terminal(TERMINAL_OPTIONS);
  const fitAddon = new FitAddon();
  const resizeObserver = new ResizeObserver(() => fitAddon.fit());
  let container: WebContainer | null = null;
  let shell: WebContainerProcess | null = null;
  let input: WritableStreamDefaultWriter<string> | null = null;
  let isMounted = false;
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

  /** 把終端機畫到指定的元素上，並跟著它的大小調整行列數 */
  function mount(element: HTMLElement) {
    terminal.open(element);
    fitAddon.fit();
    resizeObserver.observe(element);
    isMounted = true;
    startShell();
  }

  terminal.loadAddon(fitAddon);
  terminal.onData(data => {
    input?.write(data).catch(() => {});
  });
  terminal.onResize(size => shell?.resize(size));

  watch(
    source,
    nextContainer => {
      container = nextContainer;
      terminal.reset();
      startShell();
    },
    { immediate: true },
  );

  onUnmounted(() => {
    stopShell();
    resizeObserver.disconnect();
    terminal.dispose();
  });

  return { mount };
}
