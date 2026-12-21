import { WebContainer, type FileSystemTree } from '@webcontainer/api';
import { createApp, type MaybeRefOrGetter } from 'vue';
import {
  createFakeWebContainer,
  FAKE_LOCKFILE,
  FAKE_PREVIEW_URL,
  RUNNING_PROCESS,
  type FakeProcessOptions,
} from '@/test-utils/mocks/web-container';
import { resetWebContainer } from './boot';
import { useWebContainer } from '.';

vi.mock('@webcontainer/api', () => ({ WebContainer: { boot: vi.fn() } }));

const files: FileSystemTree = { 'package.json': { file: { contents: '{}' } } };

/** dev server 不會自己結束，預設讓它的 exit 永遠 pending */
function setup(processes: Record<string, FakeProcessOptions> = {}, source: MaybeRefOrGetter<FileSystemTree> = files) {
  const fake = createFakeWebContainer({ 'pnpm dev': RUNNING_PROCESS, ...processes });

  vi.mocked(WebContainer.boot).mockResolvedValue(fake.container as unknown as WebContainer);

  let composable: ReturnType<typeof useWebContainer> | undefined;

  const app = createApp({
    setup() {
      composable = useWebContainer({ files: source });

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

  it('檔案以 getter 提供時，在 start 當下才取值', async () => {
    let current: FileSystemTree = { 'old.js': { file: { contents: '' } } };
    const { start, container } = setup({}, () => current);

    current = { 'new.js': { file: { contents: '' } } };
    await start();

    expect(container.mount).toHaveBeenCalledExactlyOnceWith({ 'new.js': { file: { contents: '' } } });
  });

  it('檔案寫入後提供檔案系統', async () => {
    const { start, container, fileSystem } = setup();

    expect(fileSystem.value).toBeNull();

    await start();

    expect(container.mount).toHaveBeenCalled();
    expect(fileSystem.value).toBe(container.fs);
  });

  it('開機流程失敗時收回檔案系統', async () => {
    const { start, fileSystem } = setup({ 'pnpm install': { exit: 1 } });

    await start();

    expect(fileSystem.value).toBeNull();
  });

  it('檔案寫入後提供可以啟動行程的 WebContainer 實例', async () => {
    const { start, container, webContainer } = setup();

    expect(webContainer.value).toBeNull();

    await start();

    expect(webContainer.value).toBe(container);
  });

  it('開機流程失敗或重新開機時收回 WebContainer 實例', async () => {
    const failed = setup({ 'pnpm install': { exit: 1 } });

    await failed.start();
    expect(failed.webContainer.value).toBeNull();

    const { start, restart, webContainer } = setup();

    await start();

    // 新的一輪還沒把檔案寫進去之前，舊實例已經關閉，不能再拿來啟動行程
    const restarting = restart();

    expect(webContainer.value).toBeNull();
    await restarting;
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
    emit('server-ready', 5173, FAKE_PREVIEW_URL);

    expect(status.value).toBe('ready');
    expect(previewUrl.value).toBe(FAKE_PREVIEW_URL);
  });

  it('安裝完成後，讀回 pnpm 寫出的 lockfile', async () => {
    const { start, container, lockfile } = setup();

    await start();

    expect(container.fs.readFile).toHaveBeenCalledExactlyOnceWith('pnpm-lock.yaml', 'utf8');
    expect(lockfile.value).toBe(FAKE_LOCKFILE);
  });

  it('收集安裝與 dev server 的輸出', async () => {
    const { start, output } = setup({
      'pnpm install': { chunks: ['Packages: +12\n', 'Done in 3s\n'] },
      'pnpm dev': { ...RUNNING_PROCESS, chunks: ['VITE ready\n'] },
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
    emit('server-ready', 5173, FAKE_PREVIEW_URL);

    await vi.waitFor(() => expect(container.teardown).toHaveBeenCalledTimes(1));
    expect(status.value).toBe('starting');
  });

  it('上一個實例還在開機時就卸載並重新掛載，會等它關閉後才開下一個', async () => {
    const first = setup();

    vi.mocked(WebContainer.boot).mockImplementationOnce(() => {
      return new Promise(resolve => {
        setTimeout(() => resolve(first.container as unknown as WebContainer), 0);
      });
    });
    first.start();
    await vi.waitFor(() => expect(WebContainer.boot).toHaveBeenCalledTimes(1));
    first.app.unmount();

    const second = setup();
    const restarted = second.start();

    await Promise.resolve();
    expect(WebContainer.boot).toHaveBeenCalledTimes(1);

    await restarted;

    expect(WebContainer.boot).toHaveBeenCalledTimes(2);
    expect(first.container.teardown.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(WebContainer.boot).mock.invocationCallOrder[1],
    );
    expect(second.status.value).toBe('starting');
  });

  it('restart 會關閉目前的實例，並以當下的檔案重新開機', async () => {
    let current: FileSystemTree = { 'old.js': { file: { contents: '' } } };
    const { start, restart, container, emit, status, previewUrl, lockfile } = setup({}, () => current);

    await start();
    emit('server-ready', 5173, FAKE_PREVIEW_URL);
    expect(status.value).toBe('ready');

    current = { 'new.js': { file: { contents: '' } } };
    const restarted = restart();

    expect(status.value).toBe('booting');
    expect(previewUrl.value).toBeNull();
    expect(lockfile.value).toBeNull();

    await restarted;

    expect(container.teardown).toHaveBeenCalledTimes(1);
    expect(WebContainer.boot).toHaveBeenCalledTimes(2);
    expect(container.mount).toHaveBeenLastCalledWith({ 'new.js': { file: { contents: '' } } });
    expect(status.value).toBe('starting');
  });

  it('restart 之後，上一輪流程殘留的事件不再更新狀態', async () => {
    const { start, restart, emit, status, previewUrl } = setup();

    await start();

    const restarted = restart();

    // 這時新的一輪還沒註冊監聽，收到事件的只有上一輪留下的監聽
    emit('server-ready', 5173, FAKE_PREVIEW_URL);

    expect(status.value).toBe('booting');
    expect(previewUrl.value).toBeNull();

    await restarted;
  });
});
