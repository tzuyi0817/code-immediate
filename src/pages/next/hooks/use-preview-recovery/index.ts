import { reloadPreview } from '@webcontainer/api/utils';
import { onBeforeUnmount, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { debounce } from '@/utils/common';
import { createPreviewBridgeWritten } from '@/utils/preview-bridge';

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
  const scheduleNotice = debounce(notifyWritten, RELOAD_DELAY);
  let isCrashed = false;
  /** 復原的頁面在這個時間之前可能還沒接上熱更新，寫入時要再載入一次 */
  let settledAt = 0;
  /** 主站自己觸發了重新載入，還沒收到新頁面的回報 */
  let isReloading = false;

  function reload() {
    const target = toValue(frame);

    if (!target) return;

    isReloading = true;
    void reloadPreview(target);
  }

  /** 頁面沒出過錯時由它自己確認：熱更新失敗的檔案若已經載得進來，會回報需要重新載入 */
  function notifyWritten() {
    const url = toValue(previewUrl);

    if (!url) return;

    toValue(frame)?.contentWindow?.postMessage(createPreviewBridgeWritten(), new URL(url).origin);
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

    // 不是主站觸發的載入（例如改了入口檔，Vite 自己整頁重載）：頁面已經換新，等待中的重載不必再做。
    // 主站觸發的不能取消：等待中的那次是重載期間又寫入排的，新頁面可能載到修改前的內容
    if (!isReloading) {
      scheduleReload.cancel();
    }

    isReloading = false;
  }

  /** 檔案寫入後呼叫；由寫入觸發而不是出錯當下，錯誤的程式才不會造成無限重載 */
  function recoverAfterWrite() {
    if (isCrashed || Date.now() < settledAt) {
      scheduleReload();
    } else {
      scheduleNotice();
    }
  }

  watch(
    () => toValue(previewUrl),
    () => {
      isCrashed = false;
      settledAt = 0;
      isReloading = false;
      scheduleReload.cancel();
    },
  );

  onBeforeUnmount(() => {
    scheduleReload.cancel();
    scheduleNotice.cancel();
  });

  return { reload, markCrashed, markLoaded, recoverAfterWrite };
}
