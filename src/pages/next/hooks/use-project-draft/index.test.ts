import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type App } from 'vue';
import { useProjectStore } from '@/store';
import {
  DRAFT_BACKUP_LIMIT,
  loadDraftBackup,
  loadProjectDraft,
  parseProjectDraft,
  saveProjectDraft,
  type ProjectDraft,
  type StoredProjectDraft,
} from '@/utils/project-draft';
import { DRAFT_SAVE_DELAY, useProjectDraft } from '.';

// 只替換 IndexedDB 的讀寫；離開頁面時的備援走真正的實作與 jsdom 的 localStorage
vi.mock('@/utils/project-draft', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/project-draft')>()),
  loadProjectDraft: vi.fn(() => Promise.resolve(null)),
  saveProjectDraft: vi.fn(() => Promise.resolve()),
}));

const DRAFT: ProjectDraft = {
  files: [
    { path: 'index.html', content: 'html' },
    { path: 'src/main.ts', content: 'main' },
  ],
  folders: ['src/empty'],
  openPaths: ['src/main.ts', 'index.html'],
  activePath: 'src/main.ts',
};

/** 每個測試掛載的 app；結束時要卸載，否則殘留的 pagehide 監聽會影響下一個測試 */
let mountedApps: App[] = [];

const STORED: StoredProjectDraft = { ...DRAFT, id: 'draft-1' };

function setup(draft: StoredProjectDraft | null = null) {
  const pinia = createPinia();

  setActivePinia(pinia);
  vi.mocked(loadProjectDraft).mockResolvedValue(draft);

  const store = useProjectStore();
  let composable: ReturnType<typeof useProjectDraft> | undefined;

  const app = createApp({
    setup() {
      composable = useProjectDraft();

      return () => null;
    },
  });

  app.use(pinia).mount(document.createElement('div'));
  mountedApps = [...mountedApps, app];

  if (!composable) throw new Error('useProjectDraft 尚未初始化');

  return { store, app, ...composable };
}

/** 掛載後先把草稿還原完，之後的變更才會存 */
async function setupRestored() {
  const context = setup(STORED);

  await context.restore();

  return context;
}

/** 讓 store 的變更觸發 watcher，再把 debounce 與後續的寫入跑完 */
async function settle() {
  await nextTick();
  await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY);
}

/** 模擬 IndexedDB 的寫入在頁面卸載前沒能提交 */
function neverCommit() {
  vi.mocked(saveProjectDraft).mockReturnValue(new Promise(() => {}));
}

/** 關掉頁面後重新開啟，IndexedDB 裡仍是 `stored` */
async function reopen(stored: StoredProjectDraft | null) {
  for (const app of mountedApps) app.unmount();

  mountedApps = [];
  vi.mocked(saveProjectDraft).mockResolvedValue();

  const context = setup(stored);

  return { ...context, result: await context.restore() };
}

describe('useProjectDraft', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    for (const app of mountedApps) app.unmount();

    mountedApps = [];
    localStorage.clear();
    // 個別測試可能把寫入改成永不完成，還原成 vi.mock 裡的實作
    vi.mocked(saveProjectDraft).mockReset();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('還原存下來的專案與開著的分頁', async () => {
    const { store, restore } = setup(STORED);

    expect(await restore()).toBe('restored');
    expect(store.files).toEqual(DRAFT.files);
    expect(store.folders).toEqual(DRAFT.folders);
    expect(store.openPaths).toEqual(DRAFT.openPaths);
    expect(store.activePath).toBe('src/main.ts');
  });

  it('還原出來的草稿不會原樣再寫回去', async () => {
    const { status } = await setupRestored();

    await settle();

    expect(saveProjectDraft).not.toHaveBeenCalled();
    expect(status.value).toBe('idle');
  });

  it('沒有草稿時不動專案', async () => {
    const { store, restore } = setup();

    expect(await restore()).toBe('empty');
    expect(store.files).toEqual([]);
  });

  it('還原完成前不存檔，空專案不會蓋掉草稿', async () => {
    const { store } = setup(STORED);

    store.setProject({ files: [{ path: 'a.ts', content: '' }], folders: [] });
    await settle();

    expect(saveProjectDraft).not.toHaveBeenCalled();
  });

  it('變更在 debounce 後寫入，連續編輯只寫一次', async () => {
    const { store, status } = await setupRestored();

    store.updateFileContent('src/main.ts', 'a');
    await nextTick();
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY - 1);
    store.updateFileContent('src/main.ts', 'ab');
    await nextTick();

    expect(status.value).toBe('pending');

    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY - 1);

    expect(saveProjectDraft).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(saveProjectDraft).toHaveBeenCalledExactlyOnceWith(
      { ...DRAFT, files: [DRAFT.files[0], { path: 'src/main.ts', content: 'ab' }] },
      expect.any(String),
    );
    expect(status.value).toBe('saved');
  });

  it('分頁的變更也會存', async () => {
    const { store } = await setupRestored();

    store.closeFile('src/main.ts');
    await settle();

    expect(saveProjectDraft).toHaveBeenCalledExactlyOnceWith(
      { ...DRAFT, openPaths: ['index.html'], activePath: 'index.html' },
      expect.any(String),
    );
  });

  it('頁面即將關閉時立刻寫入尚未存的變更', async () => {
    const { store } = await setupRestored();

    store.updateFileContent('src/main.ts', 'last words');
    await nextTick();
    dispatchEvent(new Event('pagehide'));

    expect(saveProjectDraft).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY);

    expect(saveProjectDraft).toHaveBeenCalledTimes(1);
  });

  describe('離開頁面時的備援', () => {
    it('同步把尚未寫入的變更記在 localStorage，只含變更的檔案', async () => {
      const { store } = await setupRestored();

      neverCommit();
      store.updateFileContent('src/main.ts', 'last words');
      await nextTick();
      dispatchEvent(new Event('pagehide'));

      expect(loadDraftBackup()).toMatchObject({
        bases: ['draft-1'],
        files: [{ path: 'src/main.ts', content: 'last words' }],
        deleted: [],
      });
    });

    it('IndexedDB 沒寫成功就離開，重新開啟時以備援還原最後的編輯並寫回', async () => {
      const { store } = await setupRestored();

      neverCommit();
      store.updateFileContent('src/main.ts', 'last words');
      await nextTick();
      dispatchEvent(new Event('pagehide'));

      const reopened = await reopen(STORED);

      expect(reopened.result).toBe('restored');
      expect(reopened.store.files).toEqual([DRAFT.files[0], { path: 'src/main.ts', content: 'last words' }]);
      expect(reopened.status.value).toBe('pending');

      await settle();

      expect(saveProjectDraft).toHaveBeenLastCalledWith(
        expect.objectContaining({ files: reopened.store.files }),
        expect.any(String),
      );
      expect(reopened.status.value).toBe('saved');
      expect(loadDraftBackup()).toBeNull();
    });

    it('寫入中的草稿之後提交成功時，備援仍套得上', async () => {
      const { store } = await setupRestored();

      neverCommit();
      store.updateFileContent('src/main.ts', 'a');
      await settle();

      const inFlightId = vi.mocked(saveProjectDraft).mock.lastCall?.[1];

      store.updateFileContent('src/main.ts', 'ab');
      await nextTick();
      dispatchEvent(new Event('pagehide'));

      if (!inFlightId) throw new Error('沒有寫入中的草稿');

      const committed = { ...STORED, id: inFlightId, files: [DRAFT.files[0], { path: 'src/main.ts', content: 'a' }] };
      const reopened = await reopen(committed);

      expect(reopened.store.files).toEqual([DRAFT.files[0], { path: 'src/main.ts', content: 'ab' }]);
    });

    it('IndexedDB 已有更新的草稿時忽略備援', async () => {
      const { store } = await setupRestored();

      neverCommit();
      store.updateFileContent('src/main.ts', 'last words');
      await nextTick();
      dispatchEvent(new Event('pagehide'));

      const newer = { ...STORED, id: 'draft-newer', files: [{ path: 'index.html', content: 'newer' }] };
      const reopened = await reopen(newer);

      expect(reopened.store.files).toEqual(newer.files);
      expect(reopened.status.value).toBe('idle');
    });

    it('上一次寫入失敗後沒有新的變更就離開，也會留下備援', async () => {
      const { store, status } = await setupRestored();

      vi.mocked(saveProjectDraft).mockRejectedValueOnce(new Error('quota exceeded'));
      store.updateFileContent('src/main.ts', 'unsaved');
      await settle();

      expect(status.value).toBe('error');

      dispatchEvent(new Event('pagehide'));

      expect(loadDraftBackup()?.files).toEqual([{ path: 'src/main.ts', content: 'unsaved' }]);
    });

    it('寫入成功後清除先前留下的備援', async () => {
      const { store } = await setupRestored();

      neverCommit();
      store.updateFileContent('src/main.ts', 'a');
      await nextTick();
      dispatchEvent(new Event('pagehide'));

      expect(loadDraftBackup()).not.toBeNull();

      const reopened = await reopen(STORED);

      reopened.store.updateFileContent('src/main.ts', 'b');
      await settle();

      expect(loadDraftBackup()).toBeNull();
    });

    it('刪光所有檔案後 IndexedDB 沒寫成功就離開，重新開啟時視為沒有草稿，補上樣板寫入後清除備援', async () => {
      const { store } = await setupRestored();

      neverCommit();
      store.deleteEntry('index.html');
      store.deleteEntry('src');
      await nextTick();
      dispatchEvent(new Event('pagehide'));

      const reopened = await reopen(STORED);

      expect(reopened.result).toBe('empty');
      expect(reopened.store.files).toEqual([]);

      reopened.store.setProject({ files: [{ path: 'a.ts', content: '' }], folders: [] });
      await settle();

      expect(reopened.status.value).toBe('saved');
      expect(loadDraftBackup()).toBeNull();
    });

    it('刪光檔案的空專案已寫進 IndexedDB 後，新增檔案還沒寫入就離開，重新開啟以備援還原新檔案', async () => {
      const { store } = await setupRestored();

      store.deleteEntry('index.html');
      store.deleteEntry('src');
      await settle();

      const [emptyDraft, emptyId] = vi.mocked(saveProjectDraft).mock.lastCall ?? [];

      if (!emptyDraft || !emptyId) throw new Error('空專案沒有寫入');

      expect(emptyDraft.files).toEqual([]);

      neverCommit();
      store.createFile('a.ts', '');
      store.updateFileContent('a.ts', 'new content');
      await nextTick();
      dispatchEvent(new Event('pagehide'));

      // loadProjectDraft 被 mock 掉了，這裡用真正的 parseProjectDraft 驗證 IndexedDB 裡的那筆空專案
      const reopened = await reopen(parseProjectDraft({ version: 2, id: emptyId, ...emptyDraft }));

      expect(reopened.result).toBe('restored');
      expect(reopened.store.files).toEqual([{ path: 'a.ts', content: 'new content' }]);
      expect(reopened.status.value).toBe('pending');
    });

    it('IndexedDB 是刪光檔案的空專案且沒有備援時，視為沒有草稿', async () => {
      const empty = parseProjectDraft({
        version: 2,
        id: 'draft-empty',
        files: [],
        folders: [],
        openPaths: [],
        activePath: null,
      });
      const reopened = await reopen(empty);

      expect(reopened.result).toBe('empty');
      expect(reopened.store.files).toEqual([]);

      reopened.store.setProject({ files: [{ path: 'a.ts', content: '' }], folders: [] });
      await settle();

      expect(reopened.status.value).toBe('saved');
    });

    it('已套用的備援還沒寫回 IndexedDB，離開時新的備援超過上限，重新開啟仍以先前的備援還原', async () => {
      const { store } = await setupRestored();

      neverCommit();
      store.updateFileContent('src/main.ts', 'session-1');
      await nextTick();
      dispatchEvent(new Event('pagehide'));

      const second = await reopen(STORED);

      expect(second.store.files).toEqual([DRAFT.files[0], { path: 'src/main.ts', content: 'session-1' }]);

      neverCommit();
      second.store.updateFileContent('index.html', 'x'.repeat(DRAFT_BACKUP_LIMIT));
      await nextTick();
      dispatchEvent(new Event('pagehide'));

      const third = await reopen(STORED);

      expect(third.store.files).toEqual([DRAFT.files[0], { path: 'src/main.ts', content: 'session-1' }]);
    });
  });

  it('寫入失敗時回報，下一次變更成功後恢復', async () => {
    const { store, status } = await setupRestored();
    vi.mocked(saveProjectDraft).mockRejectedValueOnce(new Error('quota exceeded'));

    store.updateFileContent('src/main.ts', 'a');
    await settle();

    expect(status.value).toBe('error');

    store.updateFileContent('src/main.ts', 'ab');
    await settle();

    expect(status.value).toBe('saved');
  });

  it('卸載後不再存檔', async () => {
    const { store, app } = await setupRestored();

    store.updateFileContent('src/main.ts', 'a');
    await nextTick();
    app.unmount();
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY);
    dispatchEvent(new Event('pagehide'));

    expect(saveProjectDraft).not.toHaveBeenCalled();
  });
});
