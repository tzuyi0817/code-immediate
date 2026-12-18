import { nextTick, onUnmounted, ref, watch } from 'vue';
import { useProjectStore } from '@/store';
import { debounce } from '@/utils/common';
import {
  applyDraftBackup,
  clearDraftBackup,
  createDraftBackup,
  createDraftId,
  loadDraftBackup,
  loadProjectDraft,
  saveProjectDraft,
  writeDraftBackup,
  type DraftSnapshot,
  type ProjectDraft,
} from '@/utils/project-draft';

/** `idle`：還原完成前不存檔；`pending`：有變更等著寫入；`saved`：已寫入；`error`：上一次寫入失敗 */
export type ProjectDraftStatus = 'idle' | 'pending' | 'saved' | 'error';

/** `restored`：已放回草稿；`empty`：沒有草稿可還原；`cancelled`：讀取期間頁面已卸載，呼叫端不該再往下做 */
export type ProjectDraftRestoreResult = 'restored' | 'empty' | 'cancelled';

/** 已送出、還沒有結果的寫入 */
interface PendingWrite extends DraftSnapshot {
  id: string;
  /** 送出的順序 */
  order: number;
}

/** 最後一次變更後等多久才寫入，連續打字只會寫一次 */
export const DRAFT_SAVE_DELAY = 500;

const NO_DRAFT: DraftSnapshot = { id: null, files: [] };

/**
 * 把尚未存檔的專案暫存在瀏覽器（IndexedDB），重新整理後還在。
 *
 * 先 `restore` 才開始存：否則頁面剛載入時的空專案會把上一次的草稿蓋掉。
 * 暫存失敗只是少了這層保險，編輯與預覽不受影響，所以只反映在 `status`，不中斷頁面。
 *
 * IndexedDB 的寫入在頁面卸載時不保證會提交，所以離開頁面時另外把「還沒確定寫入的變更」同步記在 localStorage，
 * 下次還原時補上；只記增量，超過上限就放棄這層備援。
 */
export function useProjectDraft() {
  const projectStore = useProjectStore();
  const status = ref<ProjectDraftStatus>('idle');
  const schedule = debounce(save, DRAFT_SAVE_DELAY);
  let isRestored = false;
  let isUnmounted = false;
  /** 每次變更遞增；寫入完成時據此判斷這段期間有沒有更新的變更 */
  let revision = 0;
  /** 最後一份確定寫進 IndexedDB 的草稿，與它是第幾筆送出的寫入 */
  let committed = NO_DRAFT;
  let committedOrder = 0;
  let writeCount = 0;
  let pendingWrites: readonly PendingWrite[] = [];

  function takeSnapshot(): ProjectDraft {
    return {
      files: projectStore.files,
      folders: projectStore.folders,
      openPaths: projectStore.openPaths,
      activePath: projectStore.activePath,
    };
  }

  /** 標記有變更等著寫入 */
  function markPending() {
    revision += 1;
    status.value = 'pending';
    schedule();
  }

  /** 把草稿放回專案（連同開著的分頁） */
  async function restore(): Promise<ProjectDraftRestoreResult> {
    const stored = await loadProjectDraft();

    if (isUnmounted) return 'cancelled';

    // 備援以 IndexedDB 裡的那份為基準計算，套用後的內容要等寫回之後才算確定寫入
    committed = stored ?? NO_DRAFT;

    const draft = applyDraftBackup(stored, loadDraftBackup());

    if (!draft) {
      isRestored = true;

      return 'empty';
    }

    projectStore.setProject({ files: draft.files, folders: draft.folders });

    // 依序開啟分頁，最後一個自然成為作用中的分頁；草稿另外記了作用中的分頁時再切過去
    for (const path of draft.openPaths) {
      projectStore.setActivePath(path);
    }

    if (draft.activePath) projectStore.setActivePath(draft.activePath);

    // 等 watcher 跑完這一輪才開始存：剛讀出來的草稿不必原樣再寫回去
    await nextTick();

    if (isUnmounted) return 'cancelled';

    isRestored = true;

    // 備援補上了 IndexedDB 沒有的變更，盡快寫回
    if (draft !== stored) markPending();

    return 'restored';
  }

  async function save() {
    const savingRevision = revision;
    const draft = takeSnapshot();

    writeCount += 1;

    const write: PendingWrite = { id: createDraftId(), files: draft.files, order: writeCount };

    pendingWrites = [...pendingWrites, write];

    const result = await saveProjectDraft(draft, write.id).then(
      (): ProjectDraftStatus => {
        // 寫入依送出順序提交，較早送出的晚一步回來時不能蓋掉較新的那份
        if (write.order > committedOrder) {
          committed = write;
          committedOrder = write.order;
        }

        clearDraftBackup();

        return 'saved';
      },
      (): ProjectDraftStatus => 'error',
    );

    pendingWrites = pendingWrites.filter(item => item !== write);

    if (savingRevision === revision) status.value = result;
  }

  /**
   * 頁面要被關掉或重新整理時，先同步留下備援，再不等 debounce 把還沒寫的變更送出。
   * 頁面卸載後 IndexedDB 可能停在已確定的那份，或任何一筆寫入中的草稿，備援要套得上每一種。
   */
  function saveBeforeLeaving() {
    if (status.value !== 'pending' && status.value !== 'error') return;

    schedule.cancel();

    const draftBackup = createDraftBackup([committed, ...pendingWrites], takeSnapshot());

    writeDraftBackup(draftBackup);
    save();
  }

  watch([() => projectStore.entries, () => projectStore.openPaths, () => projectStore.activePath], () => {
    if (!isRestored) return;

    markPending();
  });

  addEventListener('pagehide', saveBeforeLeaving);

  onUnmounted(() => {
    isUnmounted = true;
    schedule.cancel();
    removeEventListener('pagehide', saveBeforeLeaving);
  });

  return { status, restore };
}
