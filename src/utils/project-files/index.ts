import { getAncestors, getDirName, isInside, isValidPath, normalizePath } from '@/utils/project-path';
import { isBuildOutputPath } from '@/utils/project-scan';
import type { ProjectEntries, ProjectEntriesResult, ProjectEntryError } from '@/types/project';

type EntryKind = 'file' | 'folder';

function ok(entries: ProjectEntries): ProjectEntriesResult {
  return { ok: true, entries };
}

function fail(error: ProjectEntryError): ProjectEntriesResult {
  return { ok: false, error };
}

function isFile({ files }: ProjectEntries, path: string) {
  return files.some(file => file.path === path);
}

/**
 * `folders` 只保留真正沒有內容的資料夾：底下已有檔案或更深的空資料夾時，
 * 這個資料夾能由路徑推導出來，不必再記。
 */
function withFolders(files: ProjectEntries['files'], folders: readonly string[]): ProjectEntries {
  const unique = [...new Set(folders)].filter(Boolean);

  const isDerivable = (folder: string) => {
    return files.some(file => isInside(file.path, folder)) || unique.some(other => isInside(other, folder));
  };

  return { files, folders: unique.filter(folder => !isDerivable(folder)) };
}

/** 專案內所有資料夾：明確記錄的空資料夾，加上由檔案與資料夾路徑推導出來的上層 */
export function listFolderPaths({ files, folders }: ProjectEntries): Set<string> {
  const paths = [...files.map(file => file.path), ...folders];

  return new Set([...paths.flatMap(getAncestors), ...folders]);
}

/** 新路徑能否放進專案；可以時回傳 `null` */
function checkNewPath(entries: ProjectEntries, path: string): ProjectEntryError | null {
  if (!isValidPath(path)) return 'invalid-path';

  if (getEntryKind(entries, path)) return 'already-exists';

  if (getAncestors(path).some(ancestor => isFile(entries, ancestor))) return 'parent-is-file';

  return null;
}

/**
 * 新路徑能否放一個檔案；可以時回傳 `null`。
 * 根目錄的建置輸出（dist）只能是資料夾：檔案系統裡可能已經有建置產生、專案看不到的同名資料夾，
 * 檔案寫不進去，同步會一直卡在這一步。
 */
function checkNewFilePath(entries: ProjectEntries, path: string): ProjectEntryError | null {
  const isBuildOutputRoot = isBuildOutputPath(path) && getDirName(path) === '';

  return checkNewPath(entries, path) ?? (isBuildOutputRoot ? 'invalid-path' : null);
}

/** 路徑目前是檔案、資料夾（含由檔案路徑推導出來的），或不存在 */
export function getEntryKind(entries: ProjectEntries, path: string): EntryKind | null {
  if (isFile(entries, path)) return 'file';

  const { files, folders } = entries;
  const isFolder =
    folders.some(folder => folder === path || isInside(folder, path)) || files.some(file => isInside(file.path, path));

  return isFolder ? 'folder' : null;
}

export function createFile(entries: ProjectEntries, inputPath: string, content = ''): ProjectEntriesResult {
  const path = normalizePath(inputPath);
  const error = checkNewFilePath(entries, path);

  if (error) return fail(error);

  return ok(withFolders([...entries.files, { path, content }], entries.folders));
}

export function createFolder(entries: ProjectEntries, inputPath: string): ProjectEntriesResult {
  const path = normalizePath(inputPath);
  const error = checkNewPath(entries, path);

  if (error) return fail(error);

  return ok(withFolders(entries.files, [...entries.folders, path]));
}

export function updateFileContent(entries: ProjectEntries, path: string, content: string): ProjectEntriesResult {
  if (!isFile(entries, path)) return fail('not-found');

  const files = entries.files.map(file => (file.path === path ? { ...file, content } : file));

  return ok({ ...entries, files });
}

/**
 * 改名或搬移檔案與資料夾；資料夾會連同底下所有內容一起搬。
 * 來源的上層資料夾若因此變空，會保留成空資料夾，不會跟著消失。
 */
export function renameEntry(entries: ProjectEntries, from: string, inputTo: string): ProjectEntriesResult {
  const kind = getEntryKind(entries, from);

  if (!kind) return fail('not-found');

  const to = normalizePath(inputTo);

  if (from === to) return ok(entries);

  if (isInside(to, from)) return fail('into-itself');

  const error = kind === 'file' ? checkNewFilePath(entries, to) : checkNewPath(entries, to);

  if (error) return fail(error);

  const move = (path: string) => {
    if (path === from) return to;

    return isInside(path, from) ? `${to}${path.slice(from.length)}` : path;
  };
  const files = entries.files.map(file => ({ ...file, path: move(file.path) }));
  const folders = [...entries.folders.map(move), getDirName(from)];

  return ok(withFolders(files, folders));
}

/** 刪除檔案或資料夾（含底下所有內容）；上層資料夾若因此變空，保留成空資料夾 */
export function deleteEntry(entries: ProjectEntries, path: string): ProjectEntriesResult {
  if (!getEntryKind(entries, path)) return fail('not-found');

  const isRemoved = (target: string) => target === path || isInside(target, path);

  const files = entries.files.filter(file => !isRemoved(file.path));
  const folders = [...entries.folders.filter(folder => !isRemoved(folder)), getDirName(path)];

  return ok(withFolders(files, folders));
}
