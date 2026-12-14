import { nextTick, onUnmounted, ref, watch } from 'vue';
import { useProjectStore } from '@/store';
import { debounce } from '@/utils/common';
import { loadProjectDraft, saveProjectDraft } from '@/utils/project-draft';

/** `idle`：還原完成前不存檔；`pending`：有變更等著寫入；`saved`：已寫入；`error`：上一次寫入失敗 */
export type ProjectDraftStatus = 'idle' | 'pending' | 'saved' | 'error';

/** `restored`：已放回草稿；`empty`：沒有草稿可還原；`cancelled`：讀取期間頁面已卸載，呼叫端不該再往下做 */
export type ProjectDraftRestoreResult = 'restored' | 'empty' | 'cancelled';

/** 最後一次變更後等多久才寫入，連續打字只會寫一次 */
export const DRAFT_SAVE_DELAY = 500;

/**
 * 把尚未存檔的專案暫存在瀏覽器（IndexedDB），重新整理後還在。
 *
 * 先 `restore` 才開始存：否則頁面剛載入時的空專案會把上一次的草稿蓋掉。
 * 暫存失敗只是少了這層保險，編輯與預覽不受影響，所以只反映在 `status`，不中斷頁面。
 */
export function useProjectDraft() {
  const projectStore = useProjectStore();
  const status = ref<ProjectDraftStatus>('idle');
  const schedule = debounce(save, DRAFT_SAVE_DELAY);
  let isRestored = false;
  let isUnmounted = false;
  /** 每次變更遞增；寫入完成時據此判斷這段期間有沒有更新的變更 */
  let revision = 0;

  /** 把草稿放回專案（連同開著的分頁） */
  async function restore(): Promise<ProjectDraftRestoreResult> {
    const draft = await loadProjectDraft();

    if (isUnmounted) return 'cancelled';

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

    return 'restored';
  }

  async function save() {
    const savingRevision = revision;

    const result = await saveProjectDraft({
      files: projectStore.files,
      folders: projectStore.folders,
      openPaths: projectStore.openPaths,
      activePath: projectStore.activePath,
    }).then(
      (): ProjectDraftStatus => 'saved',
      (): ProjectDraftStatus => 'error',
    );

    if (savingRevision === revision) status.value = result;
  }

  /** 頁面要被關掉或重新整理時，不等 debounce，把還沒寫的變更立刻送出 */
  function saveBeforeLeaving() {
    if (status.value !== 'pending') return;

    schedule.cancel();
    save();
  }

  watch([() => projectStore.entries, () => projectStore.openPaths, () => projectStore.activePath], () => {
    if (!isRestored) return;

    revision += 1;
    status.value = 'pending';
    schedule();
  });

  addEventListener('pagehide', saveBeforeLeaving);

  onUnmounted(() => {
    isUnmounted = true;
    schedule.cancel();
    removeEventListener('pagehide', saveBeforeLeaving);
  });

  return { status, restore };
}
