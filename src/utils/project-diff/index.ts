import {
  createFile,
  createFolder,
  deleteEntry,
  getEntryKind,
  listFolderPaths,
  updateFileContent,
} from '@/utils/project-files';
import { getAncestors } from '@/utils/project-path';
import type { ProjectEntries } from '@/types/project';

export type FileSystemOperation =
  { type: 'mkdir'; path: string } | { type: 'write'; path: string; content: string } | { type: 'remove'; path: string };

/** 只留下沒有任何上層也在清單裡的路徑 */
function withoutDescendants(paths: readonly string[]) {
  const all = new Set(paths);

  return paths.filter(path => getAncestors(path).every(ancestor => !all.has(ancestor)));
}

/** 只留下不是清單裡其他路徑上層的路徑 */
function withoutAncestors(paths: readonly string[]) {
  const ancestors = new Set(paths.flatMap(getAncestors));

  return paths.filter(path => !ancestors.has(path));
}

/**
 * 算出把檔案系統從 `previous` 變成 `next` 需要的操作，依可以直接執行的順序排列：
 * 先移除型態改變的路徑（檔案變資料夾或反過來）→ 建立資料夾 → 寫入檔案 → 移除其餘不存在的路徑。
 * 資料夾的建立與移除都只針對最外層需要的那一個路徑，由執行端遞迴處理：
 * 新增多層資料夾只產生最深那一層的操作，移除資料夾只產生最上層的操作。
 */
export function diffProjectEntries(previous: ProjectEntries, next: ProjectEntries): FileSystemOperation[] {
  const previousFiles = new Map(previous.files.map(file => [file.path, file.content]));
  const nextFiles = new Map(next.files.map(file => [file.path, file.content]));
  const previousFolders = listFolderPaths(previous);
  const nextFolders = listFolderPaths(next);

  const isGone = (path: string) => !nextFiles.has(path) && !nextFolders.has(path);

  const isRetyped = (path: string) => {
    return (previousFiles.has(path) && nextFolders.has(path)) || (previousFolders.has(path) && nextFiles.has(path));
  };

  const previousPaths = [...previousFiles.keys(), ...previousFolders];
  const removedRoots = withoutDescendants(previousPaths.filter(path => isGone(path) || isRetyped(path)));

  const toOperation = (path: string): FileSystemOperation => ({ type: 'remove', path });
  const createdFolders = withoutAncestors(
    [...nextFolders].filter(path => !previousFolders.has(path) || previousFiles.has(path)),
  );
  const writtenFiles = next.files.filter(file => previousFiles.get(file.path) !== file.content);

  return [
    ...removedRoots.filter(isRetyped).map(toOperation),
    ...createdFolders.map((path): FileSystemOperation => ({ type: 'mkdir', path })),
    ...writtenFiles.map((file): FileSystemOperation => ({ type: 'write', path: file.path, content: file.content })),
    ...removedRoots.filter(path => !isRetyped(path)).map(toOperation),
  ];
}

/** 檔案已存在就換內容，不存在就新增；內容相同、路徑不合法或被資料夾佔用時原樣回傳 */
function upsertFile(entries: ProjectEntries, path: string, content: string): ProjectEntries {
  if (entries.files.some(file => file.path === path && file.content === content)) return entries;

  const result =
    getEntryKind(entries, path) === 'file'
      ? updateFileContent(entries, path, content)
      : createFile(entries, path, content);

  return result.ok ? result.entries : entries;
}

function applyOperation(entries: ProjectEntries, operation: FileSystemOperation): ProjectEntries {
  const { type, path } = operation;

  if (type === 'write') return upsertFile(entries, path, operation.content);

  const result = type === 'mkdir' ? createFolder(entries, path) : deleteEntry(entries, path);

  return result.ok ? result.entries : entries;
}

/**
 * 把一串檔案系統操作套到專案內容上，是 `diffProjectEntries` 的反方向：
 * 用來把檔案系統那一側發生的變更（終端機裡安裝套件、產生檔案）帶回專案。
 * 套不上去的操作（路徑不合法、要刪的本來就不在…）直接略過；全部都沒有效果時回傳原本的物件。
 */
export function applyFileSystemOperations(
  entries: ProjectEntries,
  operations: readonly FileSystemOperation[],
): ProjectEntries {
  return operations.reduce(applyOperation, entries);
}
