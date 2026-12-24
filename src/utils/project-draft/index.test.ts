import { get, set } from 'idb-keyval';
import {
  applyDraftBackup,
  clearDraftBackup,
  createDraftBackup,
  createDraftId,
  DRAFT_BACKUP_LIMIT,
  loadDraftBackup,
  loadProjectDraft,
  parseProjectDraft,
  saveProjectDraft,
  writeDraftBackup,
  type ProjectDraft,
  type StoredProjectDraft,
} from '.';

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

/** 離開前的編輯：改了 index.html、刪掉 src/main.ts、新增 src/new.ts，其餘檔案不動 */
function edit(draft: ProjectDraft): ProjectDraft {
  return {
    files: [
      { path: 'index.html', content: 'edited' },
      ...draft.files.filter(file => file.path !== 'index.html' && file.path !== 'src/main.ts'),
      { path: 'src/new.ts', content: 'new' },
    ],
    folders: [],
    openPaths: ['src/new.ts'],
    activePath: 'src/new.ts',
  };
}

describe('專案草稿', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe('saveProjectDraft / loadProjectDraft', () => {
    it('讀回存入的內容，包含 lockfile', async () => {
      await saveProjectDraft(DRAFT, 'draft-1');

      expect(await loadProjectDraft()).toEqual({ ...DRAFT, id: 'draft-1' });
    });

    it('存放區讀不到時回傳 null', async () => {
      vi.mocked(get).mockRejectedValueOnce(new Error('blocked'));

      expect(await loadProjectDraft()).toBeNull();
    });

    it('存放區寫不進去時 reject', async () => {
      vi.mocked(set).mockRejectedValueOnce(new Error('quota exceeded'));

      await expect(saveProjectDraft(DRAFT, 'draft-1')).rejects.toThrow('quota exceeded');
    });
  });

  describe('parseProjectDraft', () => {
    const stored = { version: 2, id: 'draft-1', ...DRAFT };

    it('接受格式正確的草稿', () => {
      expect(parseProjectDraft(stored)).toEqual({ ...DRAFT, id: 'draft-1' });
    });

    it.each([
      ['沒有存過東西', undefined],
      ['不是物件', 'draft'],
      ['不認得的版本', { ...stored, version: 1 }],
      ['缺少識別碼', { ...stored, id: undefined }],
      ['檔案路徑重複', { ...stored, files: [...DRAFT.files, { path: 'index.html', content: '' }] }],
      ['files 不是陣列', { ...stored, files: {} }],
      ['檔案缺少內容', { ...stored, files: [{ path: 'a.ts' }] }],
      ['檔案路徑不合法', { ...stored, files: [{ path: '../a.ts', content: '' }] }],
      ['folders 不是字串陣列', { ...stored, folders: [1] }],
    ])('%s時回傳 null', (_, value) => {
      expect(parseProjectDraft(value)).toBeNull();
    });

    it('刪光檔案的空專案照樣讀回，保留識別碼', () => {
      expect(parseProjectDraft({ ...stored, files: [] })).toEqual({
        files: [],
        folders: DRAFT.folders,
        openPaths: [],
        activePath: null,
        id: 'draft-1',
      });
    });

    it('檔案已不在草稿內的分頁會被捨棄', () => {
      const draft = parseProjectDraft({ ...stored, openPaths: ['gone.ts', 'index.html'], activePath: 'gone.ts' });

      expect(draft?.openPaths).toEqual(['index.html']);
      expect(draft?.activePath).toBeNull();
    });

    it('舊草稿含有現在不允許的 .git、node_modules 時只略過那些路徑，其餘照常還原', () => {
      const draft = parseProjectDraft({
        ...stored,
        files: [...DRAFT.files, { path: '.git/config', content: '' }, { path: 'lib/node_modules/a.js', content: '' }],
        folders: [...DRAFT.folders, '.git/hooks'],
        openPaths: ['.git/config', ...DRAFT.openPaths],
        activePath: '.git/config',
      });

      expect(draft).toEqual({ ...DRAFT, activePath: null, id: 'draft-1' });
    });

    it('名稱只是以 .git 開頭的檔案不受影響', () => {
      const files = [
        { path: '.gitignore', content: 'dist' },
        { path: '.github/ci.yml', content: '' },
      ];

      expect(parseProjectDraft({ ...stored, files })?.files).toEqual(files);
    });

    it('沒有分頁狀態時仍可還原專案', () => {
      const draft = parseProjectDraft({ version: 2, id: 'draft-1', files: DRAFT.files, folders: [] });

      expect(draft?.openPaths).toEqual([]);
      expect(draft?.activePath).toBeNull();
    });
  });

  describe('離開頁面時的增量備援', () => {
    const STORED: StoredProjectDraft = { ...DRAFT, id: 'draft-1' };
    const LARGE = 'x'.repeat(DRAFT_BACKUP_LIMIT);
    const BIG_STORED: StoredProjectDraft = {
      ...STORED,
      files: [...STORED.files, { path: 'big.txt', content: LARGE }],
    };

    it('只記下與已存草稿不同的檔案與被刪除的路徑，沒變的大檔不在內', () => {
      const current = edit(BIG_STORED);
      const backup = createDraftBackup([BIG_STORED], current);

      expect(backup.files).toEqual([
        { path: 'index.html', content: 'edited' },
        { path: 'src/new.ts', content: 'new' },
      ]);
      expect(backup.deleted).toEqual(['src/main.ts']);
      expect(writeDraftBackup(backup)).toBe(true);
    });

    it('套回已存的草稿，得到離開當下的內容並保留其餘檔案', () => {
      const current = edit(BIG_STORED);
      const restored = applyDraftBackup(BIG_STORED, createDraftBackup([BIG_STORED], current));

      expect(restored?.files).toEqual(expect.arrayContaining([...current.files]));
      expect(restored?.files).toHaveLength(current.files.length);
      expect(restored).toMatchObject({ folders: [], openPaths: ['src/new.ts'], activePath: 'src/new.ts' });
    });

    it('有多個可能的基準時，套在任何一個上都得到離開當下的內容', () => {
      const inFlight: StoredProjectDraft = {
        ...STORED,
        id: 'draft-2',
        files: [
          { path: 'index.html', content: 'edited' },
          { path: 'only-in-flight.ts', content: '' },
        ],
      };
      const current = edit(STORED);
      const backup = createDraftBackup([STORED, inFlight], current);

      for (const base of [STORED, inFlight]) {
        const files = applyDraftBackup(base, backup)?.files ?? [];

        expect(files.toSorted((a, b) => a.path.localeCompare(b.path))).toEqual(
          current.files.toSorted((a, b) => a.path.localeCompare(b.path)),
        );
      }
    });

    it('已存的草稿不是備援的基準時不套用，原樣回傳', () => {
      const backup = createDraftBackup([STORED], edit(STORED));
      const other = { ...STORED, id: 'draft-other' };

      expect(applyDraftBackup(other, backup)).toBe(other);
      expect(applyDraftBackup(null, backup)).toBeNull();
    });

    it('備援把檔案全部刪除時回傳 null，而不是退回 stored', () => {
      const backup = createDraftBackup([STORED], { ...DRAFT, files: [] });

      expect(applyDraftBackup(STORED, backup)).toBeNull();
    });

    it('已存的草稿是刪光檔案的空專案時，以它為基準的備援照樣套用', () => {
      const empty: StoredProjectDraft = { ...DRAFT, files: [], openPaths: [], activePath: null, id: 'draft-empty' };
      const backup = createDraftBackup([empty], DRAFT);

      expect(applyDraftBackup(empty, backup)).toEqual(DRAFT);
    });

    it('已存的草稿是空專案且沒有可套用的備援時，當作沒有草稿', () => {
      const empty: StoredProjectDraft = { ...DRAFT, files: [], openPaths: [], activePath: null, id: 'draft-empty' };

      expect(applyDraftBackup(empty, null)).toBeNull();
      expect(applyDraftBackup(empty, createDraftBackup([STORED], DRAFT))).toBeNull();
    });

    it('還沒有任何草稿時，備援記下完整內容並可單獨還原', () => {
      const backup = createDraftBackup([{ id: null, files: [] }], DRAFT);

      expect(applyDraftBackup(null, backup)).toEqual(DRAFT);
    });

    it('寫入後讀回相同的備援，清除後讀不到', () => {
      const backup = createDraftBackup([STORED], edit(STORED));

      writeDraftBackup(backup);

      expect(loadDraftBackup()).toEqual(backup);

      clearDraftBackup();

      expect(loadDraftBackup()).toBeNull();
    });

    it('備援含有現在不允許的 .git 時只略過那些路徑，離開前的其他變更照常套用', () => {
      const current = edit(STORED);
      const withGit = {
        ...current,
        files: [...current.files, { path: '.git/config', content: '' }],
        folders: ['.git/hooks'],
        openPaths: [...current.openPaths, '.git/config'],
      };
      const base = { ...STORED, files: [...STORED.files, { path: '.git/HEAD', content: '' }] };

      writeDraftBackup(createDraftBackup([base], withGit));

      expect(applyDraftBackup(STORED, loadDraftBackup())).toEqual(current);
    });

    it('超過上限時不寫入，先前的備援保留', () => {
      const previous = createDraftBackup([STORED], edit(STORED));

      writeDraftBackup(previous);

      const huge = createDraftBackup([STORED], {
        ...DRAFT,
        files: [...DRAFT.files, { path: 'big.txt', content: LARGE }],
      });

      expect(writeDraftBackup(huge)).toBe(false);
      expect(loadDraftBackup()).toEqual(previous);
    });

    it('localStorage 寫不進去時回傳 false，不丟錯，先前的備援保留', () => {
      const previous = createDraftBackup([STORED], edit(STORED));

      writeDraftBackup(previous);
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });

      expect(writeDraftBackup(createDraftBackup([STORED], { ...DRAFT, activePath: null }))).toBe(false);
      expect(loadDraftBackup()).toEqual(previous);
    });

    it.each([
      ['不是 JSON', '{'],
      [
        '不認得的版本',
        JSON.stringify({
          version: 1,
          bases: ['draft-1'],
          files: [],
          deleted: [],
          folders: [],
          openPaths: [],
          activePath: null,
        }),
      ],
      [
        '檔案路徑不合法',
        JSON.stringify({
          version: 2,
          bases: ['draft-1'],
          files: [{ path: '../a', content: '' }],
          deleted: [],
          folders: [],
          openPaths: [],
          activePath: null,
        }),
      ],
      [
        '檔案路徑重複',
        JSON.stringify({
          version: 2,
          bases: ['draft-1'],
          files: [
            { path: 'a', content: '' },
            { path: 'a', content: '' },
          ],
          deleted: [],
          folders: [],
          openPaths: [],
          activePath: null,
        }),
      ],
      [
        '沒有基準',
        JSON.stringify({ version: 2, files: [], deleted: [], folders: [], openPaths: [], activePath: null }),
      ],
    ])('備援%s時當作沒有備援', (_, raw) => {
      localStorage.setItem('code-immediate-project-draft-backup', raw);

      expect(loadDraftBackup()).toBeNull();
    });
  });

  describe('createDraftId', () => {
    it('每次都產生不同的識別碼', () => {
      expect(createDraftId()).not.toBe(createDraftId());
    });

    it('非安全環境（沒有 crypto.randomUUID）也能產生', () => {
      const { crypto: original } = globalThis;

      vi.spyOn(globalThis, 'crypto', 'get').mockReturnValue({
        getRandomValues: array => original.getRandomValues(array),
      } as Crypto);

      const id = createDraftId();

      vi.restoreAllMocks();

      expect(id).toMatch(/^[\da-f]{32}$/);
    });
  });
});
