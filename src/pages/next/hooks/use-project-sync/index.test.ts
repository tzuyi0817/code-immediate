import { createPinia, setActivePinia } from 'pinia';
import { nextTick, shallowRef } from 'vue';
import { useProjectStore } from '@/store';
import { createFakeWebContainer } from '@/test-utils/mocks/web-container';
import { mountComposable } from '@/test-utils/mount-composable';
import { SYNC_DELAY, useProjectSync, WATCH_DELAY } from '.';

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

  const fake = createFakeWebContainer();
  const { fs } = fake.container;
  const fileSystem = shallowRef<typeof fs | null>(null);
  const onWritten = vi.fn();
  const { result: composable, app } = mountComposable(() => useProjectSync({ fileSystem, onWritten }), [pinia]);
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

  /** 模擬 WebContainer 內的行程把磁碟改成指定的內容，並等監看觸發的掃描跑完 */
  async function changeDisk(files: Record<string, string | Uint8Array>, changedPath: string, emptyFolders?: string[]) {
    fs.setContents(files, emptyFolders);
    fake.emitFileChange(changedPath);
    await vi.advanceTimersByTimeAsync(WATCH_DELAY);
  }

  /** 磁碟變動的事件到了，掃描開始前（還在等 debounce）使用者又編輯了一個檔案 */
  async function editBeforeScan(files: Record<string, string>, changedPath: string, editPath: string, content: string) {
    fs.setContents(files);
    fake.emitFileChange(changedPath);
    await vi.advanceTimersByTimeAsync(WATCH_DELAY / 2);
    store.updateFileContent(editPath, content);
    await nextTick();
    await vi.advanceTimersByTimeAsync(WATCH_DELAY / 2);
  }

  return { store, app, fs, fake, fileSystem, onWritten, connect, attach, changeDisk, editBeforeScan, ...composable };
}

/** 與 setup 放進 store 的專案相同的磁碟內容 */
const DISK = { 'index.html': 'html', 'src/main.ts': 'main' };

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

  it('把目前的專案提供為要掛載的檔案樹', () => {
    const { takeSnapshot } = setup();

    expect(takeSnapshot()).toEqual({
      'index.html': { file: { contents: 'html' } },
      src: { directory: { 'main.ts': { file: { contents: 'main' } } } },
    });
  });

  it('在 debounce 延遲後寫入編輯過的檔案，連續編輯只寫一次', async () => {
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

  it('建立資料夾、寫入新檔案並移除被刪除的檔案', async () => {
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

  it('還沒接上檔案系統時不動作，接上後補齊變更', async () => {
    const { store, fs, takeSnapshot, connect } = setup();

    takeSnapshot();
    store.updateFileContent('src/main.ts', 'edited while booting');
    await settle();

    expect(fs.writeFile).not.toHaveBeenCalled();

    await connect();

    expect(fs.writeFile).toHaveBeenCalledExactlyOnceWith('src/main.ts', 'edited while booting');
  });

  it('已掛載的快照裡已有的內容不會再寫一次', async () => {
    const { fs, attach } = setup();

    await attach();
    await settle();

    expect(fs.writeFile).not.toHaveBeenCalled();
    expect(fs.mkdir).not.toHaveBeenCalled();
    expect(fs.rm).not.toHaveBeenCalled();
  });

  it('回報寫入失敗，並在下一次變更時重試', async () => {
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

  it('變更全部寫入後才通知，沒有東西要寫或寫入失敗時不通知', async () => {
    const { store, fs, attach, onWritten } = setup();

    await attach();

    expect(onWritten).not.toHaveBeenCalled();

    fs.writeFile.mockRejectedValueOnce(new Error('disk full'));
    store.updateFileContent('src/main.ts', 'first');
    await settle();

    expect(onWritten).not.toHaveBeenCalled();

    store.updateFileContent('src/main.ts', 'second');
    await settle();

    expect(onWritten).toHaveBeenCalledOnce();
    expect(fs.writeFile.mock.invocationCallOrder.at(-1)).toBeLessThan(onWritten.mock.invocationCallOrder[0] ?? 0);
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

  describe('檔案系統 → 專案', () => {
    it('接上檔案系統後開始監看整個專案', async () => {
      const { fs, attach } = setup();

      await attach();

      expect(fs.watch).toHaveBeenCalledExactlyOnceWith('.', { recursive: true }, expect.any(Function));
    });

    it('終端機改了檔案內容（例如安裝套件改動 package.json）時，帶回專案且不再寫回去', async () => {
      const { store, fs, attach, changeDisk } = setup();

      await attach();
      await changeDisk({ ...DISK, 'index.html': 'changed in terminal' }, 'index.html');
      await settle();

      expect(store.files).toContainEqual({ path: 'index.html', content: 'changed in terminal' });
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('終端機產生的新檔案與空資料夾出現在專案裡', async () => {
      const { store, fs, attach, changeDisk } = setup();

      await attach();
      await changeDisk({ ...DISK, 'pnpm-lock.yaml': 'lock', 'src/generated/api.ts': 'api' }, 'src/generated', [
        'public',
      ]);
      await settle();

      expect(store.files).toContainEqual({ path: 'pnpm-lock.yaml', content: 'lock' });
      expect(store.files).toContainEqual({ path: 'src/generated/api.ts', content: 'api' });
      expect(store.folders).toContain('public');
      expect(fs.writeFile).not.toHaveBeenCalled();
      expect(fs.mkdir).not.toHaveBeenCalled();
    });

    it('終端機刪掉的檔案從專案移除，且不會對檔案系統再刪一次', async () => {
      const { store, fs, attach, changeDisk } = setup();

      await attach();
      await changeDisk({ 'index.html': 'html' }, 'src/main.ts', ['src']);
      await settle();

      expect(store.files).toEqual([{ path: 'index.html', content: 'html' }]);
      expect(fs.rm).not.toHaveBeenCalled();
    });

    it('終端機建置產生的 dist 不帶回專案', async () => {
      const { store, attach, changeDisk } = setup();

      await attach();
      await changeDisk({ ...DISK, 'dist/index.html': 'built', 'dist/assets/index-abc.js': 'bundle' }, 'dist');
      await settle();

      expect(store.files.map(file => file.path)).toEqual(['index.html', 'src/main.ts']);
    });

    it('專案自己的 dist 檔案在掃描後仍保留，不會被當成檔案系統刪掉的', async () => {
      const { store, attach, changeDisk } = setup();

      store.createFile('dist/lib.js', 'lib');
      await attach();
      await changeDisk({ ...DISK, 'dist/index.html': 'built' }, 'index.html');
      await settle();

      expect(store.files).toContainEqual({ path: 'dist/lib.js', content: 'lib' });
    });

    it('終端機清掉專案自己的 dist 後再編輯其中的檔案，會先補回資料夾，後續的變更照常寫入', async () => {
      const { store, fs, error, attach, changeDisk } = setup();
      const folders = new Set(['src']);

      store.createFile('dist/sub/lib.js', 'lib');
      await attach();
      fs.mkdir.mockImplementation(path => {
        folders.add(path);

        return Promise.resolve(path);
      });
      fs.writeFile.mockImplementation(path => {
        const folder = path.split('/').slice(0, -1).join('/');

        return !folder || folders.has(folder) ? Promise.resolve() : Promise.reject(new Error(`ENOENT: ${path}`));
      });

      await changeDisk(DISK, 'dist');
      store.updateFileContent('dist/sub/lib.js', 'edited');
      store.createFile('src/new.ts', 'new');
      await settle();

      expect(error.value).toBeNull();
      expect(fs.writeFile).toHaveBeenCalledWith('dist/sub/lib.js', 'edited');
      expect(fs.writeFile).toHaveBeenCalledWith('src/new.ts', 'new');
    });

    it('node_modules 裡的變動不觸發掃描', async () => {
      const { fs, fake, attach } = setup();

      await attach();
      fake.emitFileChange('node_modules/vite/package.json');
      fake.emitFileChange('node_modules');
      await vi.advanceTimersByTimeAsync(WATCH_DELAY);

      expect(fs.readdir).not.toHaveBeenCalled();
    });

    it('連續多個變動只掃描一次', async () => {
      const { fs, fake, attach } = setup();

      await attach();
      fs.setContents(DISK);
      fake.emitFileChange('package.json');
      fake.emitFileChange('pnpm-lock.yaml');
      fake.emitFileChange('src/main.ts');
      await vi.advanceTimersByTimeAsync(WATCH_DELAY);

      expect(fs.readdir.mock.calls.filter(([path]) => path === '.')).toHaveLength(1);
    });

    it('自己寫入造成的監看事件不改動專案（不形成迴圈）', async () => {
      const { store, fs, attach, changeDisk } = setup();

      await attach();
      store.updateFileContent('src/main.ts', 'edited');
      await settle();

      const { entries } = store;

      // 寫入完成後，磁碟上就是剛寫進去的內容
      await changeDisk({ ...DISK, 'src/main.ts': 'edited' }, 'src/main.ts');
      await settle();

      expect(store.entries).toBe(entries);
      expect(fs.writeFile).toHaveBeenCalledExactlyOnceWith('src/main.ts', 'edited');
    });

    it('掃描時使用者又打了字，不拿磁碟上的舊內容蓋掉還沒寫入的編輯', async () => {
      const { store, fs, attach, editBeforeScan } = setup();

      await attach();
      store.updateFileContent('src/main.ts', 'first');
      await settle();

      // 上一次寫入的監看事件到了；掃描開始前使用者繼續打字，這次的內容還在等 debounce
      await editBeforeScan({ ...DISK, 'src/main.ts': 'first' }, 'src/main.ts', 'src/main.ts', 'second');

      expect(fs.readdir).toHaveBeenCalled();
      expect(store.files).toContainEqual({ path: 'src/main.ts', content: 'second' });

      await settle();

      expect(fs.writeFile).toHaveBeenLastCalledWith('src/main.ts', 'second');
    });

    it('帶回終端機的變更時，保留使用者在其他檔案還沒寫入的編輯，之後照常寫入', async () => {
      const { store, fs, attach, editBeforeScan } = setup();

      await attach();
      await editBeforeScan({ ...DISK, 'package.json': '{"dependencies":{}}' }, 'package.json', 'src/main.ts', 'typing');

      expect(store.files).toContainEqual({ path: 'src/main.ts', content: 'typing' });

      await settle();

      expect(store.files).toContainEqual({ path: 'src/main.ts', content: 'typing' });
      expect(store.files).toContainEqual({ path: 'package.json', content: '{"dependencies":{}}' });
      expect(fs.writeFile).toHaveBeenCalledExactlyOnceWith('src/main.ts', 'typing');
    });

    it('專案收不進去的路徑（不合法的檔名）不會被當成刪除而從檔案系統移除', async () => {
      const { store, fs, attach, changeDisk } = setup();

      await attach();
      await changeDisk({ ...DISK, 'bad:name?.js': 'x' }, 'bad:name?.js');
      store.updateFileContent('src/main.ts', 'edited');
      await settle();

      expect(fs.rm).not.toHaveBeenCalled();
      expect(fs.writeFile).toHaveBeenCalledExactlyOnceWith('src/main.ts', 'edited');
    });

    it('掃描失敗時不動專案，下一次變動再試', async () => {
      const { store, fs, attach, changeDisk } = setup();

      await attach();
      fs.readdir.mockRejectedValueOnce(new Error('EIO'));
      await changeDisk({ ...DISK, 'new.js': 'new' }, 'new.js');

      expect(store.files).toHaveLength(2);

      await changeDisk({ ...DISK, 'new.js': 'new' }, 'new.js');

      expect(store.files).toContainEqual({ path: 'new.js', content: 'new' });
    });

    it('檔案系統收回（重新開機）時停止監看，還沒跑的掃描作廢', async () => {
      const { fs, fake, fileSystem, attach } = setup();

      await attach();
      fake.emitFileChange('package.json');
      fileSystem.value = null;
      await nextTick();
      await vi.advanceTimersByTimeAsync(WATCH_DELAY);

      expect(fake.getWatcher()?.close).toHaveBeenCalledTimes(1);
      expect(fs.readdir).not.toHaveBeenCalled();
    });

    it('檔案系統收回後不留下它的錯誤，還在進行的寫入失敗也不算', async () => {
      const { store, fs, error, fileSystem, attach } = setup();
      const pending = Promise.withResolvers<void>();

      await attach();
      fs.writeFile.mockRejectedValueOnce(new Error('disk full'));
      store.updateFileContent('src/main.ts', 'first');
      await settle();

      expect(error.value?.message).toBe('disk full');

      fs.writeFile.mockReturnValueOnce(pending.promise);
      store.updateFileContent('src/main.ts', 'second');
      await settle();
      fileSystem.value = null;
      await nextTick();

      expect(error.value).toBeNull();

      pending.reject(new Error('torn down'));
      await vi.advanceTimersByTimeAsync(0);

      expect(error.value).toBeNull();
    });

    it('無法監看時回報錯誤，專案 → 檔案系統的方向照常運作', async () => {
      const { store, fs, error, attach } = setup();

      fs.watch.mockImplementationOnce(() => {
        throw new Error('watch is not supported');
      });
      await attach();

      expect(error.value?.message).toBe('watch is not supported');

      store.updateFileContent('src/main.ts', 'edited');
      await settle();

      expect(fs.writeFile).toHaveBeenCalledExactlyOnceWith('src/main.ts', 'edited');
    });

    it('卸載後停止監看', async () => {
      const { app, fake, attach } = setup();

      await attach();
      app.unmount();

      expect(fake.getWatcher()?.close).toHaveBeenCalledTimes(1);
    });
  });

  it('卸載後停止同步', async () => {
    const { store, fs, attach, app } = setup();

    await attach();
    store.updateFileContent('src/main.ts', 'pending');
    await nextTick();
    app.unmount();
    await vi.advanceTimersByTimeAsync(SYNC_DELAY);

    expect(fs.writeFile).not.toHaveBeenCalled();
  });
});
