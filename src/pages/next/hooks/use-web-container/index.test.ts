import { WebContainer, type FileSystemTree } from '@webcontainer/api';
import { createFakeWebContainer, FAKE_LOCKFILE, FAKE_PREVIEW_URL } from '@/test-utils/mocks/web-container';
import { mountComposable } from '@/test-utils/mount-composable';
import { resetWebContainer } from './boot';
import { useWebContainer } from '.';
import type { MaybeRefOrGetter } from 'vue';

vi.mock('@webcontainer/api', () => ({ WebContainer: { boot: vi.fn() } }));

const files: FileSystemTree = { 'package.json': { file: { contents: '{}' } } };
/** 與 FAKE_PREVIEW_URL 對應的 port */
const PREVIEW_PORT = 5173;
const PREVIEW_SCRIPT = 'console.log("bridge")';

function setup(source: MaybeRefOrGetter<FileSystemTree> = files) {
  const fake = createFakeWebContainer();

  vi.mocked(WebContainer.boot).mockResolvedValue(fake.container as unknown as WebContainer);

  const { result, app } = mountComposable(() =>
    useWebContainer({ files: source, previewPort: PREVIEW_PORT, previewScript: PREVIEW_SCRIPT }),
  );

  return { ...fake, ...result, app };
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
    const { start, container } = setup(() => current);

    current = { 'new.js': { file: { contents: '' } } };
    await start();

    expect(container.mount).toHaveBeenCalledExactlyOnceWith({ 'new.js': { file: { contents: '' } } });
  });

  it('寫入檔案前先設定注入每個預覽頁的腳本，之後啟動的 server 都會帶著它', async () => {
    const { start, container } = setup();

    await start();

    expect(container.setPreviewScript).toHaveBeenCalledExactlyOnceWith(PREVIEW_SCRIPT);
    expect(container.setPreviewScript.mock.invocationCallOrder[0]).toBeLessThan(
      container.mount.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('沒有提供預覽腳本時不設定', async () => {
    const fake = createFakeWebContainer();

    vi.mocked(WebContainer.boot).mockResolvedValue(fake.container as unknown as WebContainer);

    const { result } = mountComposable(() => useWebContainer({ files, previewPort: PREVIEW_PORT }));

    await result.start();

    expect(fake.container.setPreviewScript).not.toHaveBeenCalled();
    expect(fake.container.mount).toHaveBeenCalled();
  });

  it('預覽腳本設定失敗時不算開機失敗：預覽照常，只是沒有 Console', async () => {
    const { start, container, status, webContainer } = setup();

    container.setPreviewScript.mockRejectedValueOnce(new Error('not supported'));
    await start();

    expect(status.value).toBe('starting');
    expect(webContainer.value).toBe(container);
  });

  it('檔案寫入後提供檔案系統', async () => {
    const { start, container, fileSystem } = setup();

    expect(fileSystem.value).toBeNull();

    await start();

    expect(container.mount).toHaveBeenCalled();
    expect(fileSystem.value).toBe(container.fs);
  });

  it('檔案寫入後提供可以啟動行程的 WebContainer 實例', async () => {
    const { start, container, webContainer } = setup();

    expect(webContainer.value).toBeNull();

    await start();

    expect(webContainer.value).toBe(container);
  });

  it('開機後失敗時收回 WebContainer 實例與檔案系統', async () => {
    const { start, emit, webContainer, fileSystem } = setup();

    await start();
    emit('error', { message: 'worker crashed' });

    expect(webContainer.value).toBeNull();
    expect(fileSystem.value).toBeNull();
  });

  it('重新開機時收回 WebContainer 實例', async () => {
    const { start, restart, webContainer } = setup();

    await start();

    // 新的一輪還沒把檔案寫進去之前，舊實例已經關閉，不能再拿來啟動行程
    const restarting = restart();

    expect(webContainer.value).toBeNull();
    await restarting;
  });

  it('開機並寫入檔案後等 dev server 啟動；安裝與啟動交給終端機，自己不啟動任何行程', async () => {
    const { start, container, status } = setup();

    await start();

    expect(WebContainer.boot).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ coep: 'credentialless' }));
    expect(container.mount).toHaveBeenCalledExactlyOnceWith(files);
    expect(container.spawn).not.toHaveBeenCalled();
    expect(status.value).toBe('starting');
  });

  it('收到 server-ready 時，提供預覽網址並進入 ready', async () => {
    const { start, emit, status, previewUrl } = setup();

    await start();
    emit('server-ready', 5173, FAKE_PREVIEW_URL);

    expect(status.value).toBe('ready');
    expect(previewUrl.value).toBe(FAKE_PREVIEW_URL);
  });

  it('dev server 就緒後，讀回安裝時寫出的 lockfile', async () => {
    const { start, emit, container, lockfile } = setup();

    await start();
    expect(container.fs.readFile).not.toHaveBeenCalled();

    emit('server-ready', 5173, FAKE_PREVIEW_URL);

    await vi.waitFor(() => expect(lockfile.value).toBe(FAKE_LOCKFILE));
    expect(container.fs.readFile).toHaveBeenCalledExactlyOnceWith('pnpm-lock.yaml', 'utf8');
  });

  it('讀不到 lockfile 時不算失敗，預覽照常提供', async () => {
    const { start, emit, container, status, lockfile } = setup();

    container.fs.readFile.mockRejectedValueOnce(new Error('ENOENT'));
    await start();
    emit('server-ready', 5173, FAKE_PREVIEW_URL);
    await Promise.resolve();

    expect(status.value).toBe('ready');
    expect(lockfile.value).toBeNull();
  });

  it('預覽的 port 關閉時（dev server 被停掉），收回預覽網址並進入 stopped', async () => {
    const { start, emit, status, previewUrl } = setup();

    await start();
    emit('server-ready', 5173, FAKE_PREVIEW_URL);
    emit('port', 5173, 'close', FAKE_PREVIEW_URL);

    expect(status.value).toBe('stopped');
    expect(previewUrl.value).toBeNull();
  });

  it('其他 port 開關不影響預覽', async () => {
    const { start, emit, status, previewUrl } = setup();

    await start();
    emit('server-ready', 5173, FAKE_PREVIEW_URL);
    emit('port', 3000, 'close', 'https://abc--3000--local.webcontainer.io');
    emit('port', 5173, 'open', FAKE_PREVIEW_URL);

    expect(status.value).toBe('ready');
    expect(previewUrl.value).toBe(FAKE_PREVIEW_URL);
  });

  it('其他 port 的 server 就緒（使用者在終端機自己開的）不會成為預覽', async () => {
    const { start, emit, status, previewUrl } = setup();

    await start();
    emit('server-ready', 3000, 'https://abc--3000--local.webcontainer.io');

    expect(status.value).toBe('starting');
    expect(previewUrl.value).toBeNull();
  });

  it('預覽已經就緒後，其他 port 的 server 就緒不會換掉預覽網址', async () => {
    const { start, emit, status, previewUrl } = setup();

    await start();
    emit('server-ready', 5173, FAKE_PREVIEW_URL);
    emit('server-ready', 5174, 'https://abc--5174--local.webcontainer.io');

    expect(status.value).toBe('ready');
    expect(previewUrl.value).toBe(FAKE_PREVIEW_URL);
  });

  it('預覽的 port 關閉後再次就緒，預覽回來', async () => {
    const { start, emit, status, previewUrl } = setup();

    await start();
    emit('server-ready', 5173, FAKE_PREVIEW_URL);
    emit('port', 5173, 'close', FAKE_PREVIEW_URL);
    emit('server-ready', 5173, FAKE_PREVIEW_URL);

    expect(status.value).toBe('ready');
    expect(previewUrl.value).toBe(FAKE_PREVIEW_URL);
  });

  it('開機失敗時，進入 error 並保留錯誤訊息', async () => {
    const { start, status, error } = setup();

    vi.mocked(WebContainer.boot).mockRejectedValue(new Error('Unable to boot'));
    await start();

    expect(status.value).toBe('error');
    expect(error.value?.message).toBe('Unable to boot');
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

  it('失敗後可以重新 start，並清掉上一次的錯誤', async () => {
    const { start, status, error } = setup();

    vi.mocked(WebContainer.boot).mockRejectedValueOnce(new Error('Unable to boot'));
    await start();
    await start();

    expect(WebContainer.boot).toHaveBeenCalledTimes(2);
    expect(status.value).toBe('starting');
    expect(error.value).toBeNull();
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
    const { start, restart, container, emit, status, previewUrl, lockfile } = setup(() => current);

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
