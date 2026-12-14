import { get, set } from 'idb-keyval';
import { loadProjectDraft, parseProjectDraft, saveProjectDraft, type ProjectDraft } from '.';

vi.mock('idb-keyval', () => {
  const store = new Map<string, unknown>();

  return {
    get: vi.fn((key: string) => Promise.resolve(store.get(key))),
    // 與 IndexedDB 一樣存的是複本，之後改動原物件不影響已存的內容
    set: vi.fn((key: string, value: unknown) => {
      store.set(key, structuredClone(value));

      return Promise.resolve();
    }),
  };
});

const DRAFT: ProjectDraft = {
  files: [
    { path: 'index.html', content: '<div id="app"></div>' },
    { path: 'src/main.ts', content: 'console.log(1)' },
    { path: 'pnpm-lock.yaml', content: "lockfileVersion: '9.0'\n" },
  ],
  folders: ['src/empty'],
  openPaths: ['src/main.ts', 'index.html'],
  activePath: 'index.html',
};

describe('專案草稿', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('saveProjectDraft / loadProjectDraft', () => {
    it('讀回存入的內容，包含 lockfile', async () => {
      await saveProjectDraft(DRAFT);

      expect(await loadProjectDraft()).toEqual(DRAFT);
    });

    it('存放區讀不到時回傳 null', async () => {
      vi.mocked(get).mockRejectedValueOnce(new Error('blocked'));

      expect(await loadProjectDraft()).toBeNull();
    });

    it('存放區寫不進去時 reject', async () => {
      vi.mocked(set).mockRejectedValueOnce(new Error('quota exceeded'));

      await expect(saveProjectDraft(DRAFT)).rejects.toThrow('quota exceeded');
    });
  });

  describe('parseProjectDraft', () => {
    const stored = { version: 1, ...DRAFT };

    it('接受格式正確的草稿', () => {
      expect(parseProjectDraft(stored)).toEqual(DRAFT);
    });

    it.each([
      ['沒有存過東西', undefined],
      ['不是物件', 'draft'],
      ['不認得的版本', { ...stored, version: 2 }],
      ['沒有任何檔案', { ...stored, files: [] }],
      ['files 不是陣列', { ...stored, files: {} }],
      ['檔案缺少內容', { ...stored, files: [{ path: 'a.ts' }] }],
      ['檔案路徑不合法', { ...stored, files: [{ path: '../a.ts', content: '' }] }],
      ['folders 不是字串陣列', { ...stored, folders: [1] }],
    ])('%s時回傳 null', (_, value) => {
      expect(parseProjectDraft(value)).toBeNull();
    });

    it('檔案已不在草稿內的分頁會被捨棄', () => {
      const draft = parseProjectDraft({ ...stored, openPaths: ['gone.ts', 'index.html'], activePath: 'gone.ts' });

      expect(draft?.openPaths).toEqual(['index.html']);
      expect(draft?.activePath).toBeNull();
    });

    it('沒有分頁狀態時仍可還原專案', () => {
      const draft = parseProjectDraft({ version: 1, files: DRAFT.files, folders: [] });

      expect(draft?.openPaths).toEqual([]);
      expect(draft?.activePath).toBeNull();
    });
  });
});
