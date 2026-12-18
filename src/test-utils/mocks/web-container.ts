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

interface FakeProcess {
  output: ReadableStream<string>;
  exit: Promise<number>;
}

interface FakeWebContainer {
  container: {
    on: Mock<(event: string, listener: Listener) => () => boolean>;
    mount: Mock<() => Promise<void>>;
    spawn: Mock<(command: string, args: string[]) => Promise<FakeProcess>>;
    fs: {
      readFile: Mock<() => Promise<string>>;
      writeFile: Mock<(path: string, content: string) => Promise<void>>;
      mkdir: Mock<(path: string, options: { recursive: true }) => Promise<string>>;
      rm: Mock<(path: string, options: { recursive: boolean; force: boolean }) => Promise<void>>;
    };
    teardown: Mock<() => void>;
  };
  /** 觸發 WebContainer 事件（server-ready、error…） */
  emit: (event: string, ...args: unknown[]) => void;
}

function createProcess({ chunks = [], exit = 0 }: FakeProcessOptions = {}): FakeProcess {
  const output = new ReadableStream<string>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });

  return { output, exit: Promise.resolve(exit) };
}

/** 以假的 WebContainer 取代真實實例，jsdom 內無法開機 */
export function createFakeWebContainer(processes: Record<string, FakeProcessOptions> = {}): FakeWebContainer {
  const listeners = new Map<string, Listener>();
  const container = {
    on: vi.fn((event: string, listener: Listener) => {
      listeners.set(event, listener);

      return () => listeners.delete(event);
    }),
    mount: vi.fn(() => Promise.resolve()),
    spawn: vi.fn((command: string, args: string[]) => {
      return Promise.resolve(createProcess(processes[[command, ...args].join(' ')]));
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

  return { container, emit };
}
