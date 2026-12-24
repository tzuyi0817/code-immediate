import { reloadPreview } from '@webcontainer/api/utils';
import { nextTick, ref } from 'vue';
import { mountComposable } from '@/test-utils/mount-composable';
import { createPreviewBridgeWritten } from '@/utils/preview-bridge';
import { RELOAD_DELAY, usePreviewRecovery } from '.';

vi.mock('@webcontainer/api/utils', () => ({ reloadPreview: vi.fn(() => Promise.resolve()) }));

function setup() {
  const frame = ref<HTMLIFrameElement | null>(document.createElement('iframe'));
  const previewUrl = ref<string | null>('https://a.test/');
  const { result, app } = mountComposable(() => usePreviewRecovery({ frame, previewUrl }));

  return { ...result, app, frame, previewUrl };
}

describe('usePreviewRecovery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('出過錯後，下一次寫入檔案等 Vite 更新完才重新載入，而且只載入一次', () => {
    const { frame, markCrashed, markLoaded, recoverAfterWrite } = setup();

    markCrashed();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).not.toHaveBeenCalled();

    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY - 1);

    expect(reloadPreview).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(reloadPreview).toHaveBeenCalledExactlyOnceWith(frame.value);

    markLoaded();
    vi.advanceTimersByTime(RELOAD_DELAY);
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).toHaveBeenCalledOnce();
  });

  it('沒有出過錯時，寫入檔案不重新載入', () => {
    const { recoverAfterWrite } = setup();

    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).not.toHaveBeenCalled();
  });

  it('重新載入期間舊頁面還在出錯時，新頁面載入後的寫入不再重新載入', () => {
    const { markCrashed, markLoaded, recoverAfterWrite } = setup();

    markCrashed();
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);
    markCrashed();
    markLoaded();
    vi.advanceTimersByTime(RELOAD_DELAY);
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).toHaveBeenCalledOnce();
  });

  it('復原的頁面剛載入時又寫入，可能收不到熱更新，所以再載入一次，但不會一直延續', () => {
    const { markCrashed, markLoaded, recoverAfterWrite } = setup();

    markCrashed();
    markLoaded();
    vi.advanceTimersByTime(RELOAD_DELAY - 1);
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).toHaveBeenCalledOnce();

    // 這次載入前頁面是正常的，剛載入時的寫入交給熱更新
    markLoaded();
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).toHaveBeenCalledOnce();
  });

  it('重新載入期間又寫入時，新頁面可能載到修改前的內容，所以再載入一次', () => {
    const { markCrashed, markLoaded, recoverAfterWrite } = setup();

    markCrashed();
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);
    recoverAfterWrite();
    markLoaded();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).toHaveBeenCalledTimes(2);
  });

  it('寫入後 Vite 自己先整頁重載時，取消等待中的重載；之後再出錯仍會恢復', () => {
    const { markCrashed, markLoaded, recoverAfterWrite } = setup();

    // 先由主站重載過一次，確認它的狀態不會留到後面
    markCrashed();
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);
    markLoaded();
    vi.advanceTimersByTime(RELOAD_DELAY);
    vi.mocked(reloadPreview).mockClear();

    markCrashed();
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY - 1);
    markLoaded();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).not.toHaveBeenCalled();

    markCrashed();
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).toHaveBeenCalledOnce();
  });

  it('頁面沒出過錯時，寫入後等 Vite 處理完才通知預覽頁，由它確認要不要重新載入', () => {
    const { frame, recoverAfterWrite } = setup();
    const postMessage = vi.fn();

    vi.spyOn(frame.value as HTMLIFrameElement, 'contentWindow', 'get').mockReturnValue({ postMessage } as never);
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY - 1);

    expect(postMessage).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(createPreviewBridgeWritten(), 'https://a.test');
    expect(reloadPreview).not.toHaveBeenCalled();
  });

  it('連續寫入時從最後一次開始等，不會載入到一半的內容', () => {
    const { markCrashed, recoverAfterWrite } = setup();

    markCrashed();
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY - 1);
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY - 1);

    expect(reloadPreview).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(reloadPreview).toHaveBeenCalledOnce();
  });

  it('重新載入後又出錯，再下一次寫入會再試一次', () => {
    const { markCrashed, recoverAfterWrite } = setup();

    for (let round = 0; round < 2; round++) {
      markCrashed();
      recoverAfterWrite();
      vi.advanceTimersByTime(RELOAD_DELAY);
    }

    expect(reloadPreview).toHaveBeenCalledTimes(2);
  });

  it('預覽網址換了就是新的頁面，先前的錯誤與等待中的重新載入都不算數', async () => {
    const { previewUrl, markCrashed, recoverAfterWrite } = setup();

    markCrashed();
    recoverAfterWrite();
    previewUrl.value = 'https://b.test/';
    await nextTick();
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).not.toHaveBeenCalled();
  });

  it('復原的頁面剛載入就換了預覽網址時，之後的寫入不重新載入', async () => {
    const { previewUrl, markCrashed, markLoaded, recoverAfterWrite } = setup();

    markCrashed();
    markLoaded();
    previewUrl.value = 'https://b.test/';
    await nextTick();
    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).not.toHaveBeenCalled();
  });

  it('預覽收起或卸載後不重新載入', () => {
    const hidden = setup();

    hidden.markCrashed();
    hidden.recoverAfterWrite();
    hidden.frame.value = null;

    const unmounted = setup();

    unmounted.markCrashed();
    unmounted.recoverAfterWrite();
    unmounted.app.unmount();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).not.toHaveBeenCalled();
  });
});
