import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type App } from 'vue';
import { useProjectStore } from '@/store';
import { loadProjectDraft, saveProjectDraft, type ProjectDraft } from '@/utils/project-draft';
import { DRAFT_SAVE_DELAY, useProjectDraft } from '.';

vi.mock('@/utils/project-draft', () => ({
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

function setup(draft: ProjectDraft | null = null) {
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
  const context = setup(DRAFT);

  await context.restore();

  return context;
}

/** 讓 store 的變更觸發 watcher，再把 debounce 與後續的寫入跑完 */
async function settle() {
  await nextTick();
  await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY);
}

describe('useProjectDraft', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    for (const app of mountedApps) app.unmount();

    mountedApps = [];
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('還原存下來的專案與開著的分頁', async () => {
    const { store, restore } = setup(DRAFT);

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
    const { store } = setup(DRAFT);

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

    expect(saveProjectDraft).toHaveBeenCalledExactlyOnceWith({
      ...DRAFT,
      files: [DRAFT.files[0], { path: 'src/main.ts', content: 'ab' }],
    });
    expect(status.value).toBe('saved');
  });

  it('分頁的變更也會存', async () => {
    const { store } = await setupRestored();

    store.closeFile('src/main.ts');
    await settle();

    expect(saveProjectDraft).toHaveBeenCalledExactlyOnceWith({
      ...DRAFT,
      openPaths: ['index.html'],
      activePath: 'index.html',
    });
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
