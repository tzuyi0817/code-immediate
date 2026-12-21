import type { Mock } from 'vitest';

export const FAKE_LOCKFILE = "lockfileVersion: '9.0'\n";
export const FAKE_PREVIEW_URL = 'https://abc--5173--local.webcontainer.io';

type Listener = (...args: unknown[]) => void;

export interface FakeProcessOptions {
  /** 行程輸出的文字片段 */
  chunks?: string[];
  /** 結束碼；傳入 Promise 可模擬持續執行中的行程（例如 dev server） */
  exit?: number | Promise<number>;
}

/** 不會自己結束的行程（dev server、shell…）：exit 永遠 pending */
export const RUNNING_PROCESS: FakeProcessOptions = { exit: new Promise<number>(() => {}) };

export interface FakeProcess {
  output: ReadableStream<string>;
  exit: Promise<number>;
  input: WritableStream<string>;
  /** 寫進行程輸入的內容（例如使用者在終端機打的字） */
  written: string[];
  kill: Mock<() => void>;
  resize: Mock<(dimensions: { cols: number; rows: number }) => void>;
}

interface FakeWebContainer {
  container: {
    on: Mock<(event: string, listener: Listener) => () => boolean>;
    mount: Mock<() => Promise<void>>;
    spawn: Mock<(command: string, args: string[], options?: unknown) => Promise<FakeProcess>>;
    fs: {
      readFile: Mock<() => Promise<string>>;
      writeFile: Mock<(path: string, content: string) => Promise<void>>;
      mkdir: Mock<(path: string, options: { recursive: true }) => Promise<string>>;
      rm: Mock<(path: string, options: { recursive: boolean; force: boolean }) => Promise<void>>;
    };
    teardown: Mock<() => void>;
  };
  /** 依啟動順序排列的所有行程 */
  processes: FakeProcess[];
  /** 以完整指令（例如 `pnpm install`、`jsh`）取得最近一次啟動的行程 */
  findProcess: (commandLine: string) => FakeProcess | undefined;
  /** 觸發 WebContainer 事件（server-ready、error…） */
  emit: (event: string, ...args: unknown[]) => void;
}

export function createFakeProcess({ chunks = [], exit = 0 }: FakeProcessOptions = {}): FakeProcess {
  const output = new ReadableStream<string>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });

  const written: string[] = [];
  const input = new WritableStream<string>({
    write(chunk) {
      written.push(chunk);
    },
  });

  return { output, exit: Promise.resolve(exit), input, written, kill: vi.fn(), resize: vi.fn() };
}

/** 以假的 WebContainer 取代真實實例，jsdom 內無法開機 */
export function createFakeWebContainer(processes: Record<string, FakeProcessOptions> = {}): FakeWebContainer {
  const listeners = new Map<string, Listener>();
  const spawned: FakeProcess[] = [];
  const latestByCommandLine = new Map<string, FakeProcess>();
  const container = {
    on: vi.fn((event: string, listener: Listener) => {
      listeners.set(event, listener);

      return () => listeners.delete(event);
    }),
    mount: vi.fn(() => Promise.resolve()),
    spawn: vi.fn((command: string, args: string[], _options?: unknown) => {
      const commandLine = [command, ...args].join(' ');
      const process = createFakeProcess(processes[commandLine]);

      spawned.push(process);
      latestByCommandLine.set(commandLine, process);

      return Promise.resolve(process);
    }),
    fs: {
      readFile: vi.fn(() => Promise.resolve(FAKE_LOCKFILE)),
      writeFile: vi.fn(() => Promise.resolve()),
      mkdir: vi.fn((path: string) => Promise.resolve(path)),
      rm: vi.fn(() => Promise.resolve()),
    },
    teardown: vi.fn(),
  };

  function emit(event: string, ...args: unknown[]) {
    listeners.get(event)?.(...args);
  }

  return { container, processes: spawned, findProcess: commandLine => latestByCommandLine.get(commandLine), emit };
}
