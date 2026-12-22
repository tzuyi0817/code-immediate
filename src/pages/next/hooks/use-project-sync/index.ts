import { onUnmounted, ref, watch, type WatchSource } from 'vue';
import { useProjectStore } from '@/store';
import { isString } from '@/utils/check-type';
import { debounce } from '@/utils/common';
import { toFileSystemTree } from '@/utils/file-system-tree';
import { applyFileSystemOperations, diffProjectEntries, type FileSystemOperation } from '@/utils/project-diff';
import { getDirName } from '@/utils/project-path';
import {
  isBuildOutputPath,
  isIgnoredPath,
  omitBuildOutput,
  PROJECT_ROOT,
  scanProjectEntries,
  type ScannableFileSystem,
} from '@/utils/project-scan';
import { toError } from '@/utils/to-error';
import type { ProjectEntries } from '@/types/project';
import type { FileSystemTree } from '@webcontainer/api';

interface FileSystemWatcher {
  close: () => void;
}

interface FileSystem extends ScannableFileSystem {
  watch: (
    path: string,
    options: { recursive: true },
    listener: (event: string, filename: string | Uint8Array) => void,
  ) => FileSystemWatcher;
  mkdir: (path: string, options: { recursive: true }) => Promise<unknown>;
  writeFile: (path: string, content: string) => Promise<unknown>;
  rm: (path: string, options: { recursive: boolean; force: boolean }) => Promise<unknown>;
}

interface UseProjectSyncOptions {
  /** 專案檔案已掛載、可以寫入的檔案系統；開機中、失敗或重新開機期間為 null */
  fileSystem: WatchSource<FileSystem | null>;
  /** 專案的變更全部寫進檔案系統後呼叫 */
  onWritten?: () => void;
}

/** 最後一次變更後等多久才寫入，連續打字只會寫一次 */
export const SYNC_DELAY = 300;
/** 檔案系統最後一次變動後等多久才掃描；安裝套件會連續動很多檔案，等它告一段落再讀一次就好 */
export const WATCH_DELAY = 300;

async function applyOperation(fileSystem: FileSystem, operation: FileSystemOperation) {
  if (operation.type === 'mkdir') {
    await fileSystem.mkdir(operation.path, { recursive: true });

    return;
  }

  if (operation.type === 'write') {
    const folder = getDirName(operation.path);

    // 掃描不看建置輸出（dist），基準不知道終端機已經清掉它，差異裡就不會有對應的 mkdir：先補回上層資料夾再寫
    if (isBuildOutputPath(folder)) {
      await fileSystem.mkdir(folder, { recursive: true });
    }

    await fileSystem.writeFile(operation.path, operation.content);

    return;
  }

  await fileSystem.rm(operation.path, { recursive: true, force: true });
}

/**
 * 讓專案內容與 WebContainer 的檔案系統雙向同步。
 *
 * 做法是記住「WebContainer 目前有的內容」（基準），兩個方向都只處理與它的差異：
 *
 * - 專案 → 檔案系統：編輯器與檔案樹的變更在 debounce 後寫入，交給裡面的 Vite 熱更新。
 *   開機時由 `takeSnapshot` 提供要掛載的內容並記成基準；檔案系統還沒就緒時先不寫，接上後一次補齊。
 * - 檔案系統 → 專案：監看檔案系統，終端機裡的行程動了檔案（安裝套件改 `package.json`、腳手架產生新檔）時，
 *   重新掃描一次，把與基準不同的地方帶回專案；`node_modules` 之類不屬於專案的資料夾不看。
 *
 * 兩個方向不會互相觸發成迴圈：自己寫進去的內容寫完就是基準，掃描回來與基準相同，不算變更；
 * 而且掃描排在寫入之後依序進行，不會讀到寫到一半的狀態，也不會拿舊內容蓋掉使用者還沒寫入的編輯。
 */
export function useProjectSync({ fileSystem: source, onWritten }: UseProjectSyncOptions) {
  const projectStore = useProjectStore();
  const error = ref<Error | null>(null);
  const schedule = debounce(flush, SYNC_DELAY);
  const scheduleScan = debounce(flushScan, WATCH_DELAY);
  let fileSystem: FileSystem | null = null;
  let watcher: FileSystemWatcher | null = null;
  let isScanQueued = false;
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
    const operations: FileSystemOperation[] = [{ type: 'write', path, content }];
    const nextEntries = applyFileSystemOperations(projectStore.entries, operations);

    // 內容與專案裡的相同（例如草稿還原後重新安裝出一樣的 lockfile）就不必再動
    if (nextEntries === projectStore.entries) return;

    // 基準的更新排進佇列：進行中的那一輪寫入結束時會覆寫基準，直接改會被它蓋掉
    queue = queue.then(() => {
      if (synced) synced = applyFileSystemOperations(synced, operations);
    });

    projectStore.setProject(nextEntries);
  }

  async function syncNow() {
    const target = fileSystem;
    const base = synced;
    const next = projectStore.entries;

    // store 每次變更都換新的物件，同一個物件代表沒有東西要送
    if (!target || !base || base === next) return;

    const operations = diffProjectEntries(base, next);

    try {
      for (const operation of operations) {
        await applyOperation(target, operation);
      }

      // 寫到一半失敗時不更新基準，下一輪會整批重送；這些操作重複執行結果相同
      if (fileSystem === target) {
        synced = next;
      }

      error.value = null;

      if (operations.length > 0) {
        onWritten?.();
      }
    } catch (error_) {
      if (fileSystem === target) {
        error.value = toError(error_);
      }
    }
  }

  function flush() {
    queue = queue.then(syncNow);
  }

  /** 掃描檔案系統，把與基準不同的地方帶回專案 */
  async function pullFileSystemChanges() {
    const target = fileSystem;
    const base = synced;

    if (!target || !base) return;

    // 掃描失敗（例如讀到一半資料夾被刪掉）就等下一次變動再掃
    const scanned = await scanProjectEntries(target).catch(() => null);

    // 掃描期間檔案系統被換掉（重新開機）時，這份結果已經不代表現在的內容
    if (!scanned || fileSystem !== target || synced !== base) return;

    // 掃描讀不到建置輸出（dist）：先從基準去掉再比對，專案自己的 dist 檔案才不會被當成刪除
    const operations = diffProjectEntries(omitBuildOutput(base), scanned);

    // 基準與專案套用同一組操作，而不是直接把掃描結果當基準：
    // 專案收不進去的路徑（例如不合法的檔名）兩邊都不會有，才不會被當成「專案刪掉了」而從檔案系統移除
    synced = applyFileSystemOperations(base, operations);

    const nextEntries = applyFileSystemOperations(projectStore.entries, operations);

    if (nextEntries !== projectStore.entries) {
      projectStore.setProject(nextEntries);
    }
  }

  function flushScan() {
    // 佇列忙時已經有一次掃描在排隊，它開始時讀到的就是最新內容，不必再排
    if (isScanQueued) return;

    isScanQueued = true;
    queue = queue.then(() => {
      isScanQueued = false;

      return pullFileSystemChanges();
    });
  }

  function stopWatching() {
    scheduleScan.cancel();
    watcher?.close();
    watcher = null;
  }

  function startWatching(target: FileSystem) {
    try {
      watcher = target.watch(PROJECT_ROOT, { recursive: true }, (_event, filename) => {
        // 安裝套件時 node_modules 裡會有成千上萬個事件，不能每個都排一次掃描
        if (isString(filename) && isIgnoredPath(filename)) return;

        scheduleScan();
      });
    } catch (error_) {
      error.value = toError(error_);
    }
  }

  // 檔案系統接上時立刻補齊開機期間的變更
  watch(source, nextFileSystem => {
    fileSystem = nextFileSystem;
    error.value = null;
    stopWatching();

    if (!nextFileSystem) return;

    startWatching(nextFileSystem);
    flush();
  });

  watch(() => projectStore.entries, schedule);

  onUnmounted(() => {
    schedule.cancel();
    stopWatching();
    fileSystem = null;
  });

  return { error, takeSnapshot, adoptFile };
}
