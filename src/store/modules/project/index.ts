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
  /** 目前在編輯器中開啟的檔案 */
  const activePath = ref<string | null>(null);

  function getEntries(): ProjectEntries {
    return { files: files.value, folders: folders.value };
  }

  /** 只接受專案內存在的檔案；其餘一律視為沒有開啟任何檔案 */
  function setActivePath(path: string | null) {
    const isFile = files.value.some(file => file.path === path);

    activePath.value = isFile ? path : null;
  }

  function setProject(entries: ProjectEntries) {
    files.value = entries.files;
    folders.value = entries.folders;
    setActivePath(activePath.value);
  }

  function apply(result: ProjectEntriesResult): ProjectEntryError | null {
    if (!result.ok) return result.error;

    setProject(result.entries);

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
    const active = activePath.value;
    const to = normalizePath(inputTo);
    const error = apply(renameProjectEntry(getEntries(), from, to));

    if (error || active === null) return error;
    // 套用結果時原路徑已不存在，activePath 會被清掉；這裡讓它跟著搬到新路徑
    if (active === from) setActivePath(to);

    if (isInside(active, from)) {
      setActivePath(`${to}${active.slice(from.length)}`);
    }

    return error;
  }

  function deleteEntry(path: string) {
    const result = deleteProjectEntry(getEntries(), path);

    return apply(result);
  }

  return {
    files,
    folders,
    activePath,
    setProject,
    setActivePath,
    createFile,
    createFolder,
    updateFileContent,
    renameEntry,
    deleteEntry,
  };
});
