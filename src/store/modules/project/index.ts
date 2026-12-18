import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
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

  /** 專案目前的完整內容；每次變更都是新的物件，可直接拿來比對前後差異 */
  const entries = computed<ProjectEntries>(() => ({ files: files.value, folders: folders.value }));

  function hasFile(path: string) {
    return files.value.some(file => file.path === path);
  }

  /**
   * 切到指定檔案，還沒開啟就先加一個分頁；不是專案內的檔案時視為沒有開啟任何檔案。
   * 路徑可以是使用者輸入的原始形式（例如 `./foo.js`），先整理成與 `files` 相同的形式再比對。
   */
  function setActivePath(input: string | null) {
    const path = input === null ? null : normalizePath(input);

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
  function commit(nextEntries: ProjectEntries, move: (path: string) => string = path => path) {
    const active = activePath.value;

    files.value = nextEntries.files;
    folders.value = nextEntries.folders;
    openPaths.value = openPaths.value.map(move).filter(hasFile);

    if (active === null) return;

    const nextActive = move(active);

    activePath.value = hasFile(nextActive) ? nextActive : (openPaths.value.at(-1) ?? null);
  }

  function setProject(nextEntries: ProjectEntries) {
    commit(nextEntries);
  }

  function apply(result: ProjectEntriesResult, move?: (path: string) => string): ProjectEntryError | null {
    if (!result.ok) return result.error;

    commit(result.entries, move);

    return null;
  }

  function createFile(path: string, content?: string) {
    const result = createProjectFile(entries.value, path, content);

    return apply(result);
  }

  function createFolder(path: string) {
    const result = createProjectFolder(entries.value, path);

    return apply(result);
  }

  function updateFileContent(path: string, content: string) {
    const result = updateProjectFileContent(entries.value, path, content);

    return apply(result);
  }

  function renameEntry(from: string, inputTo: string) {
    const to = normalizePath(inputTo);

    const move = (path: string) => {
      if (path === from) return to;

      return isInside(path, from) ? `${to}${path.slice(from.length)}` : path;
    };

    return apply(renameProjectEntry(entries.value, from, to), move);
  }

  function deleteEntry(path: string) {
    const result = deleteProjectEntry(entries.value, path);

    return apply(result);
  }

  return {
    files,
    folders,
    entries,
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
