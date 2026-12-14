import { listFolderPaths } from '@/utils/project-files';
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
