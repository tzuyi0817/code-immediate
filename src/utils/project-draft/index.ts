import { get, set } from 'idb-keyval';
import { STORAGE_PREFIX } from '@/store/constants';
import { isArray, isFunction, isObject, isString } from '@/utils/check-type';
import { isValidPath } from '@/utils/project-path';
import { isIgnoredPath } from '@/utils/project-scan';
import type { ProjectEntries, ProjectFile } from '@/types/project';

/** 尚未存檔的專案：原始碼、lockfile（就是 `files` 裡的一個檔案）與分頁狀態；不含 `node_modules` */
export interface ProjectDraft extends ProjectEntries {
  openPaths: readonly string[];
  activePath: string | null;
}

/** 從 IndexedDB 讀出的草稿；`id` 讓離開頁面時的備援判斷自己是不是接在這一份之後 */
export interface StoredProjectDraft extends ProjectDraft {
  id: string;
}

/** 某一份草稿的檔案內容；`id` 為 null 代表「還沒有任何草稿」 */
export interface DraftSnapshot {
  id: string | null;
  files: readonly ProjectFile[];
}

/** 離開頁面時同步寫進 localStorage 的增量：IndexedDB 的寫入在頁面卸載時不保證會提交，靠它補上最後的變更 */
export interface ProjectDraftBackup extends Omit<ProjectDraft, 'files'> {
  bases: (string | null)[];
  /** 對任一基準而言新增或內容不同的檔案，內容為離開當下的版本 */
  files: ProjectFile[];
  /** 存在於任一基準、離開當下已不存在的檔案 */
  deleted: string[];
}

/** 單一草稿槽位；依專案分槽等雲端存檔接上後再做 */
const DRAFT_KEY = `${STORAGE_PREFIX}-project-draft`;
const BACKUP_KEY = `${STORAGE_PREFIX}-project-draft-backup`;
/** 儲存格式的版本；格式改了就遞增，讀到別的版本直接當作沒有草稿（備援也一樣） */
const DRAFT_VERSION = 2;
/** 備援的字元上限；localStorage 每個網域約 5MB 且與其他 store 共用，超過就放棄備援 */
export const DRAFT_BACKUP_LIMIT = 512 * 1024;

function isProjectFile(value: unknown): value is ProjectFile {
  return isObject(value) && isString(value.path) && isValidPath(value.path) && isString(value.content);
}

function isPathList(value: unknown): value is string[] {
  return isArray(value) && value.every(item => isString(item) && isValidPath(item));
}

function isFileList(value: unknown): value is ProjectFile[] {
  return isArray(value) && value.every(isProjectFile) && new Set(value.map(file => file.path)).size === value.length;
}

/** 濾掉檔案或路徑清單裡位於 `.git`、`node_modules` 的項目，其餘原樣留給後續驗證 */
function omitIgnoredPaths(value: unknown) {
  if (!isArray(value)) return value;

  return value.filter(item => {
    const path = isObject(item) ? item.path : item;
    const isIgnored = isString(path) && isIgnoredPath(path);

    return !isIgnored;
  });
}

/**
 * 驗證專案內容與分頁狀態；專案本身不對就回傳 null，分頁狀態不對只是少開幾個分頁。
 * 一個檔案都沒有（刪光了）仍算合法，由呼叫端決定怎麼處理。
 */
function parseDraftContent(value: Record<string, unknown>): ProjectDraft | null {
  const { openPaths, activePath } = value;
  const files = omitIgnoredPaths(value.files);
  const folders = omitIgnoredPaths(value.folders);

  if (!isFileList(files) || !isPathList(folders)) return null;

  const paths = new Set(files.map(file => file.path));
  const restoredOpenPaths = isArray(openPaths) ? openPaths.filter(isString).filter(path => paths.has(path)) : [];

  return {
    files: files.map(({ path, content }) => ({ path, content })),
    folders,
    openPaths: restoredOpenPaths,
    activePath: isString(activePath) && restoredOpenPaths.includes(activePath) ? activePath : null,
  };
}

/**
 * 把存放區讀出來的值驗證成草稿；IndexedDB 的內容可能來自舊版程式或被外力改過，不能直接相信。
 * 除了略過 `.git`、`node_modules`，專案本身（檔案與資料夾）有任何不對就整份放棄，回傳 null；分頁狀態不對只是少開幾個分頁，盡量保留。
 * 刪光檔案的空專案也照樣回傳：離開時的備援可能以它的 `id` 為基準。
 */
export function parseProjectDraft(value: unknown): StoredProjectDraft | null {
  if (!isObject(value) || value.version !== DRAFT_VERSION || !isString(value.id)) return null;

  const draft = parseDraftContent(value);

  return draft && { ...draft, id: value.id };
}

/** 草稿的識別碼；只需唯一。`crypto.randomUUID` 只在安全環境（https、localhost）可用，其他情況改用亂數組成 */
export function createDraftId() {
  if (isFunction(crypto.randomUUID)) return crypto.randomUUID();

  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** 讀取草稿；沒有草稿、格式不符或存放區不可用（例如瀏覽器停用了 IndexedDB）時回傳 null */
export async function loadProjectDraft(): Promise<StoredProjectDraft | null> {
  try {
    return parseProjectDraft(await get(DRAFT_KEY));
  } catch {
    // 讀不到草稿不影響使用，退回預設樣板即可
    return null;
  }
}

/** 以指定的識別碼寫入草稿，覆蓋上一份；寫入失敗（例如超過配額）時 reject，由呼叫端決定怎麼呈現 */
export async function saveProjectDraft({ files, folders, openPaths, activePath }: ProjectDraft, id: string) {
  // store 交出來的是 Vue 的 reactive proxy，IndexedDB 無法複製，所以逐一攤成一般物件
  await set(DRAFT_KEY, {
    version: DRAFT_VERSION,
    id,
    files: files.map(({ path, content }) => ({ path, content })),
    folders: [...folders],
    openPaths: [...openPaths],
    activePath,
  });
}

/** 算出從 `bases` 任何一份草稿到 `current` 的增量 */
export function createDraftBackup(bases: readonly DraftSnapshot[], current: ProjectDraft): ProjectDraftBackup {
  const baseContents = bases.map(base => new Map(base.files.map(file => [file.path, file.content])));
  const currentPaths = new Set(current.files.map(file => file.path));
  const deleted = new Set(
    bases.flatMap(base => base.files.map(file => file.path)).filter(path => !currentPaths.has(path)),
  );

  return {
    bases: bases.map(base => base.id),
    files: current.files
      .filter(file => baseContents.some(contents => contents.get(file.path) !== file.content))
      .map(({ path, content }) => ({ path, content })),
    deleted: [...deleted],
    folders: [...current.folders],
    openPaths: [...current.openPaths],
    activePath: current.activePath,
  };
}

/**
 * 寫入備援；超過上限或 localStorage 寫不進去時只放棄這一份，回傳是否寫入。
 * 舊的備援不動：它可能是上次套用後、還沒寫回 IndexedDB 的唯一一份；基準對不上的，下次還原時自然略過。
 */
export function writeDraftBackup(backup: ProjectDraftBackup) {
  const serialized = JSON.stringify({ version: DRAFT_VERSION, ...backup });

  if (serialized.length > DRAFT_BACKUP_LIMIT) return false;

  try {
    localStorage.setItem(BACKUP_KEY, serialized);

    return true;
  } catch {
    return false;
  }
}

/** 讀取備援；沒有、格式不符或讀不到時回傳 null */
export function loadDraftBackup(): ProjectDraftBackup | null {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    const value: unknown = raw === null ? null : JSON.parse(raw);

    if (!isObject(value) || value.version !== DRAFT_VERSION) return null;

    const { bases, activePath } = value;
    const [files, deleted, folders, openPaths] = [value.files, value.deleted, value.folders, value.openPaths].map(
      omitIgnoredPaths,
    );
    const isBaseList = isArray(bases) && bases.every(base => base === null || isString(base));

    if (!isBaseList || !isFileList(files) || !isPathList(deleted) || !isPathList(folders)) return null;
    if (!isPathList(openPaths) || (activePath !== null && !isString(activePath))) return null;

    return { bases, files, deleted, folders, openPaths, activePath };
  } catch {
    return null;
  }
}

export function clearDraftBackup() {
  try {
    localStorage.removeItem(BACKUP_KEY);
  } catch {
    // localStorage 不可用不影響使用，退回預設樣板即可
  }
}

/**
 * 把備援套回從 IndexedDB 讀出的草稿；備援不是接在這份草稿之後（例如 IndexedDB 其實已寫入最新內容），
 * 或套用結果不是合法的專案時，沿用 `stored`。
 * 結果一個檔案都不剩（離開前刪光了）時回傳 null：當作沒有草稿。
 */
export function applyDraftBackup(
  stored: StoredProjectDraft | null,
  backup: ProjectDraftBackup | null,
): ProjectDraft | null {
  // IndexedDB 可能停在刪光檔案的空專案：它的 id 仍是備援的基準，但本身當作沒有草稿
  const fallback = stored?.files.length ? stored : null;

  if (!backup?.bases.includes(stored?.id ?? null)) return fallback;

  const deleted = new Set(backup.deleted);
  const changed = new Map(backup.files.map(file => [file.path, file.content]));
  const keptFiles = (stored?.files ?? []).filter(file => !deleted.has(file.path));
  const kept = keptFiles.map(file => ({ path: file.path, content: changed.get(file.path) ?? file.content }));
  const keptPaths = new Set(kept.map(file => file.path));
  const added = backup.files.filter(file => !keptPaths.has(file.path));
  const files = [...kept, ...added];

  if (files.length === 0) return null;

  return (
    parseDraftContent({
      files,
      folders: backup.folders,
      openPaths: backup.openPaths,
      activePath: backup.activePath,
    }) ?? fallback
  );
}
