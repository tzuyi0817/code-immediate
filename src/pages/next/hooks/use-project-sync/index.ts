import { onUnmounted, ref, watch, type WatchSource } from 'vue';
import { useProjectStore } from '@/store';
import { debounce } from '@/utils/common';
import { toFileSystemTree } from '@/utils/file-system-tree';
import { diffProjectEntries, type FileSystemOperation } from '@/utils/project-diff';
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

  return { error, takeSnapshot };
}
