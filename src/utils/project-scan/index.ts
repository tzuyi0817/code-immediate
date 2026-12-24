import { isString } from '@/utils/check-type';
import { EXCLUDED_DIRECTORIES } from '@/utils/project-path';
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

/** 不屬於專案內容的資料夾，不該進編輯器與暫存；與路徑驗證共用同一份名單 */
const IGNORED_DIRECTORIES = new Set(EXCLUDED_DIRECTORIES);
/** 專案根目錄在檔案系統裡的路徑；掃描與監看都從這裡開始 */
export const PROJECT_ROOT = '.';
/**
 * 根目錄下的建置輸出資料夾（Vite 預設的 outDir）：終端機建置產生的檔案不帶回專案。
 * 只看根目錄，`packages/app/dist` 這類可能是原始碼的資料夾照常同步。
 */
const BUILD_OUTPUT_DIRECTORIES = new Set(['dist']);

/** 路徑是否位於不屬於專案內容的資料夾裡（或就是那個資料夾） */
export function isIgnoredPath(path: string) {
  return path.split('/').some(segment => IGNORED_DIRECTORIES.has(segment));
}

/** 路徑是否位於根目錄的建置輸出資料夾裡（或就是那個資料夾） */
export function isBuildOutputPath(path: string) {
  const [root = ''] = path.split('/', 1);

  return BUILD_OUTPUT_DIRECTORIES.has(root);
}

/**
 * 去掉位於建置輸出資料夾裡的檔案與資料夾。掃描讀不到這些路徑，
 * 拿專案內容與掃描結果比對前先去掉，專案自己的 `dist` 才不會被當成「檔案系統刪掉了」。
 */
export function omitBuildOutput(entries: ProjectEntries): ProjectEntries {
  return {
    files: entries.files.filter(file => !isBuildOutputPath(file.path)),
    folders: entries.folders.filter(folder => !isBuildOutputPath(folder)),
  };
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

  const toPath = (name: string) => (directory === PROJECT_ROOT ? name : `${directory}/${name}`);

  const visible = children.filter(child => {
    return !IGNORED_DIRECTORIES.has(child.name) && !isBuildOutputPath(toPath(child.name));
  });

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
