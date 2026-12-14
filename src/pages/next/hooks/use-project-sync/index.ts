import { onUnmounted, ref, watch, type WatchSource } from 'vue';
import { useProjectStore } from '@/store';
import { debounce } from '@/utils/common';
import { toFileSystemTree } from '@/utils/file-system-tree';
import { diffProjectEntries, type FileSystemOperation } from '@/utils/project-diff';
import { createFile, getEntryKind, updateFileContent } from '@/utils/project-files';
import { toError } from '@/utils/to-error';
import type { ProjectEntries } from '@/types/project';
import type { FileSystemTree } from '@webcontainer/api';

interface FileSystem {
  mkdir: (path: string, options: { recursive: true }) => Promise<unknown>;
  writeFile: (path: string, content: string) => Promise<unknown>;
  rm: (path: string, options: { recursive: boolean; force: boolean }) => Promise<unknown>;
}

interface UseProjectSyncOptions {
  /** 專案檔案已掛載、可以寫入的檔案系統；開機中、失敗或重新開機期間為 null */
  fileSystem: WatchSource<FileSystem | null>;
}

/** 最後一次變更後等多久才寫入，連續打字只會寫一次 */
export const SYNC_DELAY = 300;

function applyOperation(fileSystem: FileSystem, operation: FileSystemOperation) {
  if (operation.type === 'mkdir') {
    return fileSystem.mkdir(operation.path, { recursive: true });
  }

  if (operation.type === 'write') {
    return fileSystem.writeFile(operation.path, operation.content);
  }

  return fileSystem.rm(operation.path, { recursive: true, force: true });
}

/** 檔案已存在就換內容，不存在就新增；路徑不合法或被資料夾佔用時原樣回傳 */
function upsertFile(entries: ProjectEntries, path: string, content: string): ProjectEntries {
  const result =
    getEntryKind(entries, path) === 'file'
      ? updateFileContent(entries, path, content)
      : createFile(entries, path, content);

  return result.ok ? result.entries : entries;
}

/**
 * 把專案內容的變更同步進 WebContainer 的檔案系統，交給裡面的 Vite 熱更新。
 *
 * 做法是記住「WebContainer 目前有的內容」，每次只送出與它的差異：
 * 開機時由 `takeSnapshot` 提供要掛載的內容並記下來，之後的變更在 debounce 後寫入。
 * 檔案系統還沒就緒（開機中）時先不寫，等 `fileSystem` 有值後一次補齊。
 */
export function useProjectSync({ fileSystem: source }: UseProjectSyncOptions) {
  const projectStore = useProjectStore();
  const error = ref<Error | null>(null);
  const schedule = debounce(flush, SYNC_DELAY);
  let fileSystem: FileSystem | null = null;
  /** WebContainer 檔案系統目前的內容；還沒掛載過時為 null */
  let synced: ProjectEntries | null = null;
  /** 讓每一輪寫入依序進行，後一輪以前一輪完成後的內容為基準 */
  let queue: Promise<void> = Promise.resolve();

  /** 取得要掛載到 WebContainer 的內容，並以它作為之後比對差異的基準 */
  function takeSnapshot(): FileSystemTree {
    synced = projectStore.entries;

    return toFileSystemTree(synced.files, synced.folders);
  }

  /**
   * 把 WebContainer 內產生的檔案（例如安裝後寫出的 lockfile）收進專案。
   * 它本來就在檔案系統裡，所以同時記進基準：不會被當成差異再寫回去一次。
   */
  function adoptFile(path: string, content: string) {
    // 內容與專案裡的相同（例如草稿還原後重新安裝出一樣的 lockfile）就不必再動
    if (projectStore.files.some(file => file.path === path && file.content === content)) return;

    // 基準的更新排進佇列：進行中的那一輪寫入結束時會覆寫基準，直接改會被它蓋掉
    queue = queue.then(() => {
      if (synced) {
        synced = upsertFile(synced, path, content);
      }
    });

    projectStore.setProject(upsertFile(projectStore.entries, path, content));
  }

  async function syncNow() {
    const target = fileSystem;
    const base = synced;
    const next = projectStore.entries;

    // store 每次變更都換新的物件，同一個物件代表沒有東西要送
    if (!target || !base || base === next) return;

    try {
      for (const operation of diffProjectEntries(base, next)) {
        await applyOperation(target, operation);
      }

      // 寫到一半失敗時不更新基準，下一輪會整批重送；這些操作重複執行結果相同
      if (fileSystem === target) synced = next;

      error.value = null;
    } catch (error_) {
      error.value = toError(error_);
    }
  }

  function flush() {
    queue = queue.then(syncNow);
  }

  // 檔案系統接上時立刻補齊開機期間的變更
  watch(source, nextFileSystem => {
    fileSystem = nextFileSystem;

    if (nextFileSystem) flush();
  });

  watch(() => projectStore.entries, schedule);

  onUnmounted(() => {
    schedule.cancel();
    fileSystem = null;
  });

  return { error, takeSnapshot, adoptFile };
}
