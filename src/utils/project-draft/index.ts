import { get, set } from 'idb-keyval';
import { STORAGE_PREFIX } from '@/store/constants';
import { isArray, isObject, isString } from '@/utils/check-type';
import { isValidPath } from '@/utils/project-path';
import type { ProjectEntries, ProjectFile } from '@/types/project';

/** 尚未存檔的專案：原始碼、lockfile（就是 `files` 裡的一個檔案）與分頁狀態；不含 `node_modules` */
export interface ProjectDraft extends ProjectEntries {
  openPaths: readonly string[];
  activePath: string | null;
}

/** 單一草稿槽位；依專案分槽等雲端存檔接上後再做 */
const DRAFT_KEY = `${STORAGE_PREFIX}-project-draft`;
/** 儲存格式的版本；格式改了就遞增，讀到別的版本直接當作沒有草稿 */
const DRAFT_VERSION = 1;

function isProjectFile(value: unknown): value is ProjectFile {
  return isObject(value) && isString(value.path) && isValidPath(value.path) && isString(value.content);
}

function isPathList(value: unknown): value is string[] {
  return isArray(value) && value.every(item => isString(item) && isValidPath(item));
}

/**
 * 把存放區讀出來的值驗證成草稿；IndexedDB 的內容可能來自舊版程式或被外力改過，不能直接相信。
 * 專案本身（檔案與資料夾）有任何不對就整份放棄，回傳 null；分頁狀態不對只是少開幾個分頁，盡量保留。
 */
export function parseProjectDraft(value: unknown): ProjectDraft | null {
  if (!isObject(value) || value.version !== DRAFT_VERSION) return null;

  const { files, folders, openPaths, activePath } = value;

  if (!isArray(files) || files.length === 0 || !files.every(isProjectFile)) return null;
  if (!isPathList(folders)) return null;

  const paths = new Set(files.map(file => file.path));
  const restoredOpenPaths = isArray(openPaths) ? openPaths.filter(isString).filter(path => paths.has(path)) : [];

  return {
    files: files.map(({ path, content }) => ({ path, content })),
    folders,
    openPaths: restoredOpenPaths,
    activePath: isString(activePath) && restoredOpenPaths.includes(activePath) ? activePath : null,
  };
}

/** 讀取草稿；沒有草稿、格式不符或存放區不可用（例如瀏覽器停用了 IndexedDB）時回傳 null */
export async function loadProjectDraft(): Promise<ProjectDraft | null> {
  try {
    return parseProjectDraft(await get(DRAFT_KEY));
  } catch {
    // 讀不到草稿不影響使用，退回預設樣板即可
    return null;
  }
}

/** 寫入草稿，覆蓋上一份；寫入失敗（例如超過配額）時 reject，由呼叫端決定怎麼呈現 */
export async function saveProjectDraft({ files, folders, openPaths, activePath }: ProjectDraft) {
  // store 交出來的是 Vue 的 reactive proxy，IndexedDB 無法複製，所以逐一攤成一般物件
  await set(DRAFT_KEY, {
    version: DRAFT_VERSION,
    files: files.map(({ path, content }) => ({ path, content })),
    folders: [...folders],
    openPaths: [...openPaths],
    activePath,
  });
}
