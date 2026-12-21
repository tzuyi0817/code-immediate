import { isString } from '@/utils/check-type';
import type { ProjectEntries, ProjectFile } from '@/types/project';

interface DirectoryEntry {
  name: string;
  isDirectory: () => boolean;
}

/** 掃描需要的檔案系統操作；WebContainer 的 `fs` 符合這個形狀 */
export interface ScannableFileSystem {
  readdir: (path: string, options: { withFileTypes: true }) => Promise<DirectoryEntry[]>;
  readFile: (path: string) => Promise<Uint8Array | string>;
}

/** 平台自己放檔案的資料夾（例如包住使用者設定的 Vite 設定）；在檔案系統裡，但不是專案內容 */
export const PLATFORM_DIRECTORY = '.code-immediate';
/** 不屬於專案內容的資料夾：安裝產物、版本控制資料與平台的檔案，不該進編輯器與暫存 */
const IGNORED_DIRECTORIES = new Set(['node_modules', '.git', PLATFORM_DIRECTORY]);
/** 專案根目錄在檔案系統裡的路徑；掃描與監看都從這裡開始 */
export const PROJECT_ROOT = '.';

/** 路徑是否位於不屬於專案內容的資料夾裡（或就是那個資料夾） */
export function isIgnoredPath(path: string) {
  return path.split('/').some(segment => IGNORED_DIRECTORIES.has(segment));
}

/** 讀出文字檔的內容；不是 UTF-8 文字（圖片、字型等二進位檔）或讀取途中被刪掉時回傳 null */
async function readTextFile(fileSystem: ScannableFileSystem, path: string) {
  try {
    const content = await fileSystem.readFile(path);

    return isString(content) ? content : new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    return null;
  }
}

async function scanDirectory(fileSystem: ScannableFileSystem, directory: string): Promise<ProjectEntries> {
  const children = await fileSystem.readdir(directory, { withFileTypes: true });
  const visible = children.filter(child => !IGNORED_DIRECTORIES.has(child.name));

  const toPath = (name: string) => (directory === PROJECT_ROOT ? name : `${directory}/${name}`);

  const results = await Promise.all(
    visible.map(async (child): Promise<ProjectEntries> => {
      const path = toPath(child.name);

      if (child.isDirectory()) return scanDirectory(fileSystem, path);

      const content = await readTextFile(fileSystem, path);

      return { files: content === null ? [] : [{ path, content }], folders: [] };
    }),
  );

  const files: ProjectFile[] = results.flatMap(result => result.files);
  const folders = results.flatMap(result => result.folders);
  // 只記沒有任何內容的資料夾，其餘的由底下的路徑推導（與 ProjectEntries 的約定一致）
  const isEmpty = directory !== PROJECT_ROOT && files.length === 0 && folders.length === 0;

  return { files, folders: isEmpty ? [directory] : folders };
}

/**
 * 把檔案系統目前的內容讀成專案內容：所有文字檔與空資料夾，略過 `node_modules` 等不屬於專案的資料夾。
 * 二進位檔不會出現在結果裡：專案目前只存文字，硬讀進來只會得到亂碼。
 */
export function scanProjectEntries(fileSystem: ScannableFileSystem): Promise<ProjectEntries> {
  return scanDirectory(fileSystem, PROJECT_ROOT);
}
