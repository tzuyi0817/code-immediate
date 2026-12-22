import type { Mock } from 'vitest';

export const FAKE_LOCKFILE = "lockfileVersion: '9.0'\n";
export const FAKE_PREVIEW_URL = 'https://abc--5173--local.webcontainer.io';

type Listener = (...args: unknown[]) => void;
type WatchListener = (event: 'rename' | 'change', filename: string) => void;
type DiskContent = string | Uint8Array;

interface FakeDirectoryEntry {
  name: string;
  isDirectory: () => boolean;
}

export interface FakeDisk {
  readdir: Mock<(path: string, options: { withFileTypes: true }) => Promise<FakeDirectoryEntry[]>>;
  readFile: Mock<(path: string, encoding?: string) => Promise<DiskContent>>;
  /** 把磁碟內容整個換成指定的檔案與空資料夾，模擬 WebContainer 內的行程改了檔案 */
  setContents: (files: Record<string, DiskContent>, emptyFolders?: readonly string[]) => void;
}

/**
 * 可以用 readdir／readFile 讀的假磁碟。
 * `readFile` 帶 encoding 時固定回傳 lockfile（開機流程讀回 lockfile 用），不帶時回傳磁碟上的位元組。
 */
export function createFakeDisk(
  initialFiles: Record<string, DiskContent> = {},
  initialEmptyFolders: readonly string[] = [],
): FakeDisk {
  let files = new Map(Object.entries(initialFiles));
  let emptyFolders = [...initialEmptyFolders];

  function listChildren(directory: string): FakeDirectoryEntry[] {
    const prefix = directory === '.' ? '' : `${directory}/`;
    /** 直接子項的名稱 → 是否為資料夾 */
    const kinds = new Map<string, boolean>();

    function add(path: string, isFolder: boolean) {
      if (!path.startsWith(prefix) || path.length === prefix.length) return;

      const [name = '', ...rest] = path.slice(prefix.length).split('/');

      kinds.set(name, isFolder || rest.length > 0);
    }

    for (const path of files.keys()) add(path, false);
    for (const path of emptyFolders) add(path, true);

    return [...kinds].map(([name, isFolder]) => ({ name, isDirectory: () => isFolder }));
  }

  return {
    readdir: vi.fn((path: string) => Promise.resolve(listChildren(path))),
    readFile: vi.fn((path: string, encoding?: string) => {
      if (encoding) return Promise.resolve(FAKE_LOCKFILE);

      const content = files.get(path);

      if (content === undefined) return Promise.reject(new Error(`ENOENT: ${path}`));

      return Promise.resolve(typeof content === 'string' ? new TextEncoder().encode(content) : content);
    }),
    setContents(nextFiles, nextEmptyFolders = []) {
      files = new Map(Object.entries(nextFiles));
      emptyFolders = [...nextEmptyFolders];
    },
  };
}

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
    setPreviewScript: Mock<(scriptSrc: string) => Promise<void>>;
    spawn: Mock<(command: string, args: string[], options?: unknown) => Promise<FakeProcess>>;
    fs: FakeDisk & {
      watch: Mock<(path: string, options: { recursive: true }, listener: WatchListener) => { close: Mock<() => void> }>;
      writeFile: Mock<(path: string, content: string) => Promise<void>>;
      mkdir: Mock<(path: string, options: { recursive: true }) => Promise<string>>;
      rm: Mock<(path: string, options: { recursive: boolean; force: boolean }) => Promise<void>>;
    };
    teardown: Mock<() => void>;
  };
  /** 依啟動順序排列的所有行程 */
  processes: FakeProcess[];
  /** 以完整指令（例如 `jsh`）取得最近一次啟動的行程 */
  findProcess: (commandLine: string) => FakeProcess | undefined;
  /** 觸發 WebContainer 事件（server-ready、error…） */
  emit: (event: string, ...args: unknown[]) => void;
  /** 觸發檔案監看的事件：WebContainer 內有行程動了這個路徑 */
  emitFileChange: (filename: string) => void;
  /** 最近一次 fs.watch 回傳的監看器 */
  getWatcher: () => { close: Mock<() => void> } | undefined;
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
  let watchListener: WatchListener | undefined;
  let watcher: { close: Mock<() => void> } | undefined;
  const container = {
    on: vi.fn((event: string, listener: Listener) => {
      listeners.set(event, listener);

      return () => listeners.delete(event);
    }),
    mount: vi.fn(() => Promise.resolve()),
    setPreviewScript: vi.fn((_scriptSrc: string) => Promise.resolve()),
    spawn: vi.fn((command: string, args: string[], _options?: unknown) => {
      const commandLine = [command, ...args].join(' ');
      const process = createFakeProcess(processes[commandLine]);

      spawned.push(process);
      latestByCommandLine.set(commandLine, process);

      return Promise.resolve(process);
    }),
    fs: {
      ...createFakeDisk(),
      watch: vi.fn((_path: string, _options: { recursive: true }, listener: WatchListener) => {
        watchListener = listener;
        watcher = { close: vi.fn() };

        return watcher;
      }),
      writeFile: vi.fn(() => Promise.resolve()),
      mkdir: vi.fn((path: string) => Promise.resolve(path)),
      rm: vi.fn(() => Promise.resolve()),
    },
    teardown: vi.fn(),
  };

  function emit(event: string, ...args: unknown[]) {
    listeners.get(event)?.(...args);
  }

  return {
    container,
    processes: spawned,
    findProcess: commandLine => latestByCommandLine.get(commandLine),
    emit,
    emitFileChange: filename => watchListener?.('change', filename),
    getWatcher: () => watcher,
  };
}
