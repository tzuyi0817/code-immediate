import { defineStore } from 'pinia';
import { ref } from 'vue';
import {
  createFile as createProjectFile,
  createFolder as createProjectFolder,
  deleteEntry as deleteProjectEntry,
  renameEntry as renameProjectEntry,
  updateFileContent as updateProjectFileContent,
} from '@/utils/project-files';
import type { ProjectEntries, ProjectEntriesResult, ProjectEntryError, ProjectFile } from '@/types/project';

export const useProjectStore = defineStore('project', () => {
  const files = ref<readonly ProjectFile[]>([]);
  /** 沒有任何內容的資料夾；有內容的資料夾由 `files` 的路徑推導 */
  const folders = ref<readonly string[]>([]);

  function getEntries(): ProjectEntries {
    return { files: files.value, folders: folders.value };
  }

  function setProject(entries: ProjectEntries) {
    files.value = entries.files;
    folders.value = entries.folders;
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

  function renameEntry(from: string, to: string) {
    const result = renameProjectEntry(getEntries(), from, to);

    return apply(result);
  }

  function deleteEntry(path: string) {
    const result = deleteProjectEntry(getEntries(), path);

    return apply(result);
  }

  return { files, folders, setProject, createFile, createFolder, updateFileContent, renameEntry, deleteEntry };
});
