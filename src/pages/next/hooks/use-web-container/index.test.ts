import { WebContainer, type FileSystemTree } from '@webcontainer/api';
import { createApp } from 'vue';
import { resetWebContainer } from './boot';
import { useWebContainer } from '.';

vi.mock('@webcontainer/api', () => ({ WebContainer: { boot: vi.fn() } }));

type Listener = (...args: unknown[]) => void;

interface FakeProcessOptions {
  /** 行程輸出的文字片段 */
  chunks?: string[];
  /** 結束碼；傳入 Promise 可模擬持續執行中的行程（例如 dev server） */
  exit?: number | Promise<number>;
}

const files: FileSystemTree = { 'package.json': { file: { contents: '{}' } } };
const LOCKFILE = "lockfileVersion: '9.0'\n";
const PREVIEW_URL = 'https://abc--5173--local.webcontainer.io';

function createProcess({ chunks = [], exit = 0 }: FakeProcessOptions = {}) {
  const output = new ReadableStream<string>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });

  return { output, exit: Promise.resolve(exit) };
}

/** 以假的 WebContainer 取代真實實例：真實版本需要 cross-origin isolation 與 StackBlitz 的 CDN，jsdom 內無法開機 */
function createContainer(processes: Record<string, FakeProcessOptions> = {}) {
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
    fs: { readFile: vi.fn(() => Promise.resolve(LOCKFILE)) },
    teardown: vi.fn(),
  };

  function emit(event: string, ...args: unknown[]) {
    listeners.get(event)?.(...args);
  }

  return { container, emit };
}

/** dev server 不會自己結束，預設讓它的 exit 永遠 pending */
function setup(processes: Record<string, FakeProcessOptions> = {}) {
  const fake = createContainer({ 'pnpm dev': { exit: new Promise<number>(() => {}) }, ...processes });

  vi.mocked(WebContainer.boot).mockResolvedValue(fake.container as unknown as WebContainer);

  let composable: ReturnType<typeof useWebContainer> | undefined;

  const app = createApp({
    setup() {
      composable = useWebContainer({ files });

      return () => null;
    },
  });

  app.mount(document.createElement('div'));

  if (!composable) throw new Error('useWebContainer 尚未初始化');

  return { ...fake, ...composable, app };
}

describe('useWebContainer', () => {
  afterEach(() => {
    resetWebContainer();
    vi.clearAllMocks();
  });

  it('呼叫 start 前維持 idle，不會開機', () => {
    const { status, previewUrl } = setup();

    expect(status.value).toBe('idle');
    expect(previewUrl.value).toBeNull();
    expect(WebContainer.boot).not.toHaveBeenCalled();
  });

  it('依序開機、寫入檔案、以 pnpm 安裝並啟動 dev server', async () => {
    const { start, container, status } = setup();

    await start();

    expect(WebContainer.boot).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ coep: 'credentialless' }));
    expect(container.mount).toHaveBeenCalledExactlyOnceWith(files);
    expect(container.spawn.mock.calls).toEqual([
      ['pnpm', ['install']],
      ['pnpm', ['dev']],
    ]);
    expect(container.mount.mock.invocationCallOrder[0]).toBeLessThan(container.spawn.mock.invocationCallOrder[0]);
    expect(status.value).toBe('starting');
  });

  it('收到 server-ready 時，提供預覽網址並進入 ready', async () => {
    const { start, emit, status, previewUrl } = setup();

    await start();
    emit('server-ready', 5173, PREVIEW_URL);

    expect(status.value).toBe('ready');
    expect(previewUrl.value).toBe(PREVIEW_URL);
  });

  it('安裝完成後，讀回 pnpm 寫出的 lockfile', async () => {
    const { start, container, lockfile } = setup();

    await start();

    expect(container.fs.readFile).toHaveBeenCalledExactlyOnceWith('pnpm-lock.yaml', 'utf8');
    expect(lockfile.value).toBe(LOCKFILE);
  });

  it('收集安裝與 dev server 的輸出', async () => {
    const { start, output } = setup({
      'pnpm install': { chunks: ['Packages: +12\n', 'Done in 3s\n'] },
      'pnpm dev': { chunks: ['VITE ready\n'], exit: new Promise<number>(() => {}) },
    });

    await start();

    await vi.waitFor(() => {
      expect(output.value).toEqual(['Packages: +12\n', 'Done in 3s\n', 'VITE ready\n']);
    });
  });

  it('安裝失敗時，進入 error 且不啟動 dev server', async () => {
    const { start, container, status, error } = setup({ 'pnpm install': { exit: 1 } });

    await start();

    expect(status.value).toBe('error');
    expect(error.value?.message).toContain('pnpm install');
    expect(container.spawn).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(container.teardown).toHaveBeenCalledTimes(1));
  });

  it('開機失敗時，進入 error 並保留錯誤訊息', async () => {
    const { start, status, error } = setup();

    vi.mocked(WebContainer.boot).mockRejectedValue(new Error('Unable to boot'));
    await start();

    expect(status.value).toBe('error');
    expect(error.value?.message).toBe('Unable to boot');
  });

  it('dev server 意外結束時，進入 error', async () => {
    const { start, status, error } = setup({ 'pnpm dev': { exit: 1 } });

    await start();

    await vi.waitFor(() => expect(status.value).toBe('error'));
    expect(error.value?.message).toContain('dev server');
  });

  it('WebContainer 回報內部錯誤時，進入 error', async () => {
    const { start, emit, status, error } = setup();

    await start();
    emit('error', { message: 'worker crashed' });

    expect(status.value).toBe('error');
    expect(error.value?.message).toBe('worker crashed');
  });

  it('進行中再次呼叫 start，不會重複開機', async () => {
    const { start } = setup();

    await Promise.all([start(), start()]);

    expect(WebContainer.boot).toHaveBeenCalledTimes(1);
  });

  it('失敗後可以重新 start，並清掉上一次的錯誤與輸出', async () => {
    const { start, status, error, output } = setup();

    vi.mocked(WebContainer.boot).mockRejectedValueOnce(new Error('Unable to boot'));
    await start();
    await start();

    expect(WebContainer.boot).toHaveBeenCalledTimes(2);
    expect(status.value).toBe('starting');
    expect(error.value).toBeNull();
    expect(output.value).toEqual([]);
  });

  it('元件卸載時關閉 WebContainer，之後的事件不再更新狀態', async () => {
    const { start, app, container, emit, status } = setup();

    await start();
    app.unmount();
    emit('server-ready', 5173, PREVIEW_URL);

    await vi.waitFor(() => expect(container.teardown).toHaveBeenCalledTimes(1));
    expect(status.value).toBe('starting');
  });
});
