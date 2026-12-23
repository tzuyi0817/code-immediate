import { reloadPreview } from '@webcontainer/api/utils';
import { onBeforeUnmount, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { debounce } from '@/utils/common';

interface UsePreviewRecoveryOptions {
  /** 預覽的 iframe */
  frame: MaybeRefOrGetter<HTMLIFrameElement | null>;
  /** 預覽的網址；換了就是新的頁面，先前的狀態不算數 */
  previewUrl: MaybeRefOrGetter<string | null>;
}

/** 檔案寫入後等多久才重新載入：要讓 Vite 先發現檔案變了，太早載入會拿到修改前的模組 */
export const RELOAD_DELAY = 500;

/**
 * 預覽頁出過錯後，在下一次寫入檔案時重新載入它。
 *
 * 執行期錯誤可能讓 Vue 的元件樹損壞，或讓頁面根本沒掛載成功，之後把程式改對了，熱更新也接不回去。
 * 由主站重新載入而不是讓預覽頁自己判斷：頁面在模組頂層就丟錯時收不到任何熱更新，沒有時機可以自救。
 * 代價是出過錯後的下一次編輯會清掉預覽頁的狀態，並回到首頁。
 */
export function usePreviewRecovery({ frame, previewUrl }: UsePreviewRecoveryOptions) {
  const scheduleReload = debounce(reload, RELOAD_DELAY);
  let isCrashed = false;
  /** 復原的頁面在這個時間之前可能還沒接上熱更新，寫入時要再載入一次 */
  let settledAt = 0;

  function reload() {
    const target = toValue(frame);

    if (!target) return;

    void reloadPreview(target);
  }

  function markCrashed() {
    isCrashed = true;
  }

  /** 新的頁面開始載入，先前頁面的錯誤不算數 */
  function markLoaded() {
    if (isCrashed) {
      settledAt = Date.now() + RELOAD_DELAY;
    }

    isCrashed = false;
  }

  /** 檔案寫入後呼叫；由寫入觸發而不是出錯當下，錯誤的程式才不會造成無限重載 */
  function recoverAfterWrite() {
    if (isCrashed || Date.now() < settledAt) {
      scheduleReload();
    }
  }

  watch(
    () => toValue(previewUrl),
    () => {
      isCrashed = false;
      settledAt = 0;
      scheduleReload.cancel();
    },
  );

  onBeforeUnmount(scheduleReload.cancel);

  return { markCrashed, markLoaded, recoverAfterWrite };
}
