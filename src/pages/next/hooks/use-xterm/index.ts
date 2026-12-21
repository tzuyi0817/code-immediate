import { FitAddon } from '@xterm/addon-fit';
import { Terminal, type ITerminalOptions } from '@xterm/xterm';
import { onUnmounted } from 'vue';
import { TERMINAL_THEME } from './theme';

const TERMINAL_OPTIONS: ITerminalOptions = {
  fontSize: 13,
  fontFamily: 'Menlo, Monaco, "Courier New", monospace',
  theme: TERMINAL_THEME,
  /** 程式自己指定的顏色（256 色、true color）不在色盤內，對比不足時由 xterm 自動調亮 */
  minimumContrastRatio: 4.5,
};

/**
 * 建立一個 xterm 終端機，掛到畫面上之後跟著容器的大小調整行列數，元件卸載時釋放。
 * 掛載前就可以寫入，內容會留到畫出來的時候。
 */
export function useXterm() {
  const terminal = new Terminal(TERMINAL_OPTIONS);
  const fitAddon = new FitAddon();
  let element: HTMLElement | null = null;

  function fit() {
    // 所在的分頁被藏起來時大小是 0，照這個排版會把行列數縮到最小，切回來前的內容就被重排壞了
    if (!element || element.clientWidth === 0 || element.clientHeight === 0) return;

    fitAddon.fit();
  }

  const resizeObserver = new ResizeObserver(fit);

  /** 把終端機畫到指定的元素上，並跟著它的大小調整行列數 */
  function mount(target: HTMLElement) {
    element = target;
    terminal.open(target);
    fit();
    resizeObserver.observe(target);
  }

  terminal.loadAddon(fitAddon);

  onUnmounted(() => {
    resizeObserver.disconnect();
    terminal.dispose();
  });

  return { terminal, mount };
}
