import { customRef, onScopeDispose, ref, type Ref } from 'vue';
import type { ProjectEntryError } from '@/types/project';

export interface EntryMode<Mode extends string> {
  mode: Ref<Mode | null>;
  error: Ref<ProjectEntryError | null>;
  /** 每次開啟都換一個值，輸入框以它為 key：同一個模式再開一次也會重新掛載、取得焦點 */
  openKey: Ref<number>;
  /** 立即切換模式並清掉錯誤，同時作廢尚未執行的關閉 */
  setMode: (next: Mode | null) => void;
  /** 輸入框失焦時呼叫，見 useEntryMode 的說明 */
  closeAfterPointer: () => void;
  /** 輸入框重新取得焦點時呼叫：作廢尚未執行的關閉 */
  keepOpen: () => void;
}

/** 這些事件都代表「按著的指標已經放開，或不會再收到放開」；漏掉任何一個都會讓狀態卡在按著 */
const POINTER_RELEASE_EVENTS = ['pointerup', 'pointercancel', 'contextmenu', 'dragstart'] as const;

/** 指標是否按著；整頁共用一組監聽，第一次使用時安裝 */
let isPointerHeld = false;
let isTracking = false;

function holdPointer() {
  isPointerHeld = true;
}

function releasePointer() {
  isPointerHeld = false;
}

function trackPointer() {
  if (isTracking) return;

  isTracking = true;
  document.addEventListener('pointerdown', holdPointer, { capture: true });

  for (const type of POINTER_RELEASE_EVENTS) {
    document.addEventListener(type, releasePointer, { capture: true });
  }

  // 按著時切換視窗，放開的事件不會回到這個頁面
  addEventListener('blur', releasePointer);
}

/** 泛型的 ref／shallowRef 推不出 Ref<Mode | null>（回傳型別是延後求值的條件型別），改用 customRef 自行追蹤 */
function modeRef<Mode extends string>(): Ref<Mode | null> {
  let current: Mode | null = null;

  return customRef<Mode | null>((track, trigger) => ({
    get() {
      track();

      return current;
    },
    set(next) {
      current = next;
      trigger();
    },
  }));
}

/**
 * 檔案樹裡新增、改名輸入框的開關狀態。
 *
 * 輸入框失焦就關閉，但不能當下關：失焦發生在按下指標時，立刻移除輸入列會讓下方各列在放開前上移，
 * 這次點擊落到別列，等於沒點到。因此等指標放開、這次點擊處理完（下一個 task）才關；
 * 觸控的失焦發生在放開之後，同樣延到下一個 task，點擊已經派送完畢。
 */
export function useEntryMode<Mode extends string>(): EntryMode<Mode> {
  trackPointer();

  const mode = modeRef<Mode>();
  const error = ref<ProjectEntryError | null>(null);
  const openKey = ref(0);
  let generation = 0;
  let waiting: AbortController | null = null;

  function invalidatePendingClose() {
    generation += 1;
    waiting?.abort();
    waiting = null;
  }

  function setMode(next: Mode | null) {
    invalidatePendingClose();
    mode.value = next;
    error.value = null;

    if (next !== null) openKey.value += 1;
  }

  function closeAfterPointer() {
    invalidatePendingClose();

    const own = generation;
    const close = () => {
      if (own === generation) setMode(null);
    };

    if (!isPointerHeld) {
      setTimeout(close, 0);

      return;
    }

    const controller = new AbortController();
    const onRelease = () => {
      controller.abort();
      setTimeout(close, 0);
    };

    waiting = controller;

    for (const type of POINTER_RELEASE_EVENTS) {
      document.addEventListener(type, onRelease, { capture: true, signal: controller.signal });
    }
  }

  onScopeDispose(invalidatePendingClose);

  return { mode, error, openKey, setMode, closeAfterPointer, keepOpen: invalidatePendingClose };
}
