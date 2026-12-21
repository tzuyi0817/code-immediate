import type { Mock } from 'vitest';

type DataListener = (data: string) => void;
type ResizeListener = (size: { cols: number; rows: number }) => void;

/** jsdom 沒有版面與 canvas，xterm 無法真的開起來；以記錄呼叫的假終端機取代 */
export class FakeTerminal {
  private static current: FakeTerminal | undefined;

  cols = 80;
  rows = 24;
  /** 寫到畫面上的內容 */
  written: string[] = [];
  open: Mock<(element: HTMLElement) => void> = vi.fn();
  reset: Mock<() => void> = vi.fn(() => {
    this.written = [];
  });
  dispose: Mock<() => void> = vi.fn();
  loadAddon: Mock<(addon: FakeFitAddon) => void> = vi.fn();
  private dataListeners: DataListener[] = [];
  private resizeListeners: ResizeListener[] = [];

  constructor() {
    FakeTerminal.current = this;
  }

  /** 測試之間清掉已建立的終端機 */
  static reset() {
    FakeTerminal.current = undefined;
  }

  static get latest() {
    if (!FakeTerminal.current) throw new Error('尚未建立終端機');

    return FakeTerminal.current;
  }

  write(chunk: string) {
    this.written.push(chunk);
  }

  writeln(line: string) {
    this.written.push(`${line}\n`);
  }

  onData(listener: DataListener) {
    this.dataListeners.push(listener);

    return { dispose() {} };
  }

  onResize(listener: ResizeListener) {
    this.resizeListeners.push(listener);

    return { dispose() {} };
  }

  /** 模擬使用者在終端機輸入 */
  type(data: string) {
    for (const listener of this.dataListeners) listener(data);
  }

  /** 模擬終端機因容器大小改變而重新排版 */
  resizeTo(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;

    for (const listener of this.resizeListeners) listener({ cols, rows });
  }
}

export class FakeFitAddon {
  fit: Mock<() => void> = vi.fn();
}
