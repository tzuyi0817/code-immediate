import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, shallowRef } from 'vue';
import { useProjectStore } from '@/store';
import { createFakeWebContainer } from '@/test-utils/mocks/web-container';
import { SYNC_DELAY, useProjectSync } from '.';

function setup() {
  const pinia = createPinia();

  setActivePinia(pinia);

  const store = useProjectStore();

  store.setProject({
    files: [
      { path: 'index.html', content: 'html' },
      { path: 'src/main.ts', content: 'main' },
    ],
    folders: [],
  });

  const { fs } = createFakeWebContainer().container;
  const fileSystem = shallowRef<typeof fs | null>(null);
  let composable: ReturnType<typeof useProjectSync> | undefined;

  const app = createApp({
    setup() {
      composable = useProjectSync({ fileSystem });

      return () => null;
    },
  });

  app.use(pinia).mount(document.createElement('div'));

  if (!composable) throw new Error('useProjectSync 尚未初始化');

  const { takeSnapshot } = composable;

  /** 接上檔案系統，並等接上時的那一輪補齊結束 */
  async function connect() {
    fileSystem.value = fs;
    await nextTick();
    await vi.advanceTimersByTimeAsync(0);
  }

  /** 模擬開機完成：掛載目前內容後接上檔案系統 */
  async function attach() {
    takeSnapshot();
    await connect();
  }

  return { store, app, fs, connect, attach, ...composable };
}

/** 讓 store 的變更觸發 watcher，再把 debounce 與後續的非同步寫入跑完 */
async function settle() {
  await nextTick();
  await vi.advanceTimersByTimeAsync(SYNC_DELAY);
}

describe('useProjectSync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('provides the current project as the tree to mount', () => {
    const { takeSnapshot } = setup();

    expect(takeSnapshot()).toEqual({
      'index.html': { file: { contents: 'html' } },
      src: { directory: { 'main.ts': { file: { contents: 'main' } } } },
    });
  });

  it('writes an edited file after the debounce delay, once for a burst of edits', async () => {
    const { store, fs, attach } = setup();

    await attach();
    store.updateFileContent('src/main.ts', 'a');
    await nextTick();
    await vi.advanceTimersByTimeAsync(SYNC_DELAY - 1);
    store.updateFileContent('src/main.ts', 'ab');
    await nextTick();
    await vi.advanceTimersByTimeAsync(SYNC_DELAY - 1);

    expect(fs.writeFile).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(fs.writeFile).toHaveBeenCalledExactlyOnceWith('src/main.ts', 'ab');
  });

  it('creates folders, writes new files and removes deleted ones', async () => {
    const { store, fs, attach } = setup();

    await attach();
    store.createFile('src/components/Foo.vue', 'foo');
    store.deleteEntry('index.html');
    await settle();

    expect(fs.mkdir).toHaveBeenCalledExactlyOnceWith('src/components', { recursive: true });
    expect(fs.writeFile).toHaveBeenCalledExactlyOnceWith('src/components/Foo.vue', 'foo');
    expect(fs.rm).toHaveBeenCalledExactlyOnceWith('index.html', { recursive: true, force: true });
    expect(fs.mkdir.mock.invocationCallOrder[0]).toBeLessThan(fs.writeFile.mock.invocationCallOrder[0] ?? 0);
  });

  it('does nothing while no file system is attached, then catches up when one is', async () => {
    const { store, fs, takeSnapshot, connect } = setup();

    takeSnapshot();
    store.updateFileContent('src/main.ts', 'edited while booting');
    await settle();

    expect(fs.writeFile).not.toHaveBeenCalled();

    await connect();

    expect(fs.writeFile).toHaveBeenCalledExactlyOnceWith('src/main.ts', 'edited while booting');
  });

  it('does not write anything that the mounted snapshot already contains', async () => {
    const { fs, attach } = setup();

    await attach();
    await settle();

    expect(fs.writeFile).not.toHaveBeenCalled();
    expect(fs.mkdir).not.toHaveBeenCalled();
    expect(fs.rm).not.toHaveBeenCalled();
  });

  it('reports a failed write and retries it with the next change', async () => {
    const { store, fs, attach, error } = setup();

    await attach();
    fs.writeFile.mockRejectedValueOnce(new Error('disk full'));
    store.updateFileContent('src/main.ts', 'first');
    await settle();

    expect(error.value?.message).toBe('disk full');

    store.updateFileContent('index.html', 'second');
    await settle();

    expect(fs.writeFile).toHaveBeenCalledWith('src/main.ts', 'first');
    expect(fs.writeFile).toHaveBeenCalledWith('index.html', 'second');
    expect(error.value).toBeNull();
  });

  it('收進 WebContainer 內產生的檔案時不會再寫回去', async () => {
    const { store, fs, attach, adoptFile } = setup();

    await attach();
    adoptFile('pnpm-lock.yaml', 'lock v1');
    await settle();

    expect(store.files).toContainEqual({ path: 'pnpm-lock.yaml', content: 'lock v1' });
    expect(fs.writeFile).not.toHaveBeenCalled();

    adoptFile('pnpm-lock.yaml', 'lock v2');
    await settle();

    expect(store.files).toContainEqual({ path: 'pnpm-lock.yaml', content: 'lock v2' });
    expect(fs.writeFile).not.toHaveBeenCalled();
  });

  it('收進的內容與專案裡的相同時不動專案', async () => {
    const { store, fs, attach, adoptFile } = setup();

    await attach();
    adoptFile('pnpm-lock.yaml', 'lock');
    await settle();

    const { entries } = store;

    adoptFile('pnpm-lock.yaml', 'lock');
    await settle();

    expect(store.entries).toBe(entries);
    expect(fs.writeFile).not.toHaveBeenCalled();
  });

  it('寫入進行到一半時收進的檔案也不會再寫回去', async () => {
    const { store, fs, attach, adoptFile } = setup();
    const write = Promise.withResolvers<void>();

    await attach();
    fs.writeFile.mockReturnValueOnce(write.promise);
    store.updateFileContent('src/main.ts', 'edited');
    await settle();

    adoptFile('pnpm-lock.yaml', 'lock');
    write.resolve();
    await settle();

    expect(fs.writeFile).toHaveBeenCalledExactlyOnceWith('src/main.ts', 'edited');
  });

  it('收進檔案的同時發生的編輯仍會寫入', async () => {
    const { store, fs, attach, adoptFile } = setup();

    await attach();
    store.updateFileContent('src/main.ts', 'edited');
    adoptFile('pnpm-lock.yaml', 'lock');
    await settle();

    expect(fs.writeFile).toHaveBeenCalledExactlyOnceWith('src/main.ts', 'edited');
  });

  it('stops syncing after unmount', async () => {
    const { store, fs, attach, app } = setup();

    await attach();
    store.updateFileContent('src/main.ts', 'pending');
    await nextTick();
    app.unmount();
    await vi.advanceTimersByTimeAsync(SYNC_DELAY);

    expect(fs.writeFile).not.toHaveBeenCalled();
  });
});
