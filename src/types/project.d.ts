/** 專案內的一個文字檔 */
export interface ProjectFile {
  /** 相對於專案根目錄的 POSIX 路徑（不含開頭的 `/`） */
  path: string;
  content: string;
}

/** 專案的檔案結構 */
export interface ProjectEntries {
  /** 唯一會送到後端的資料，資料夾由路徑推導 */
  files: readonly ProjectFile[];
  /** 只記錄「沒有任何內容的資料夾」，僅存在本地，讓使用者能先建資料夾再放檔案 */
  folders: readonly string[];
}

export type ProjectEntryError =
  /** 路徑為空、含不合法字元或保留名稱 */
  | 'invalid-path'
  /** 目標路徑已有檔案或資料夾 */
  | 'already-exists'
  /** 來源路徑不存在 */
  | 'not-found'
  /** 路徑的某一層上層已經是檔案 */
  | 'parent-is-file'
  /** 資料夾不能搬進自己底下 */
  | 'into-itself';

export type ProjectEntriesResult = { ok: true; entries: ProjectEntries } | { ok: false; error: ProjectEntryError };
