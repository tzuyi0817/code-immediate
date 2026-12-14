import { defineStore } from 'pinia';
import { ref } from 'vue';
import {
  createFile as createProjectFile,
  createFolder as createProjectFolder,
  deleteEntry as deleteProjectEntry,
  renameEntry as renameProjectEntry,
  updateFileContent as updateProjectFileContent,
} from '@/utils/project-files';
import { isInside, normalizePath } from '@/utils/project-path';
import type { ProjectEntries, ProjectEntriesResult, ProjectEntryError, ProjectFile } from '@/types/project';

export const useProjectStore = defineStore('project', () => {
  const files = ref<readonly ProjectFile[]>([]);
  /** 沒有任何內容的資料夾；有內容的資料夾由 `files` 的路徑推導 */
  const folders = ref<readonly string[]>([]);
  /** 以分頁開啟中的檔案，依開啟順序排列 */
  const openPaths = ref<readonly string[]>([]);
  /** 目前顯示在編輯器裡的檔案；一定是 `openPaths` 的其中一個 */
  const activePath = ref<string | null>(null);

  function getEntries(): ProjectEntries {
    return { files: files.value, folders: folders.value };
  }

  function hasFile(path: string) {
    return files.value.some(file => file.path === path);
  }

  /** 切到指定檔案，還沒開啟就先加一個分頁；不是專案內的檔案時視為沒有開啟任何檔案 */
  function setActivePath(path: string | null) {
    if (path === null || !hasFile(path)) {
      activePath.value = null;

      return;
    }

    if (!openPaths.value.includes(path)) {
      openPaths.value = [...openPaths.value, path];
    }

    activePath.value = path;
  }

  /** 關閉分頁；關掉的是目前的檔案時，改顯示原位置右邊（沒有就左邊）的分頁 */
  function closeFile(path: string) {
    const index = openPaths.value.indexOf(path);

    if (index === -1) return;

    const remaining = openPaths.value.filter(openPath => openPath !== path);

    openPaths.value = remaining;

    if (activePath.value === path) {
      activePath.value = remaining[index] ?? remaining.at(-1) ?? null;
    }
  }

  /**
   * 套用新的專案內容，並讓分頁跟上：
   * `move` 把舊路徑換成新路徑（改名時用）；檔案已不存在的分頁會關掉，
   * 目前的檔案被關掉時退回最後一個還開著的分頁。
   */
  function commit(entries: ProjectEntries, move: (path: string) => string = path => path) {
    const active = activePath.value;

    files.value = entries.files;
    folders.value = entries.folders;
    openPaths.value = openPaths.value.map(move).filter(hasFile);

    if (active === null) return;

    const nextActive = move(active);

    activePath.value = hasFile(nextActive) ? nextActive : (openPaths.value.at(-1) ?? null);
  }

  function setProject(entries: ProjectEntries) {
    commit(entries);
  }

  function apply(result: ProjectEntriesResult, move?: (path: string) => string): ProjectEntryError | null {
    if (!result.ok) return result.error;

    commit(result.entries, move);

    return null;
  }

  function createFile(path: string, content?: string) {
    const result = createProjectFile(getEntries(), path, content);

    return apply(result);
  }

  function createFolder(path: string) {
    const result = createProjectFolder(getEntries(), path);

    return apply(result);
  }

  function updateFileContent(path: string, content: string) {
    const result = updateProjectFileContent(getEntries(), path, content);

    return apply(result);
  }

  function renameEntry(from: string, inputTo: string) {
    const to = normalizePath(inputTo);

    const move = (path: string) => {
      if (path === from) return to;

      return isInside(path, from) ? `${to}${path.slice(from.length)}` : path;
    };

    return apply(renameProjectEntry(getEntries(), from, to), move);
  }

  function deleteEntry(path: string) {
    const result = deleteProjectEntry(getEntries(), path);

    return apply(result);
  }

  return {
    files,
    folders,
    openPaths,
    activePath,
    setProject,
    setActivePath,
    closeFile,
    createFile,
    createFolder,
    updateFileContent,
    renameEntry,
    deleteEntry,
  };
});
