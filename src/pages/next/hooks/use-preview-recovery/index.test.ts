import { reloadPreview } from '@webcontainer/api/utils';
import { nextTick, ref } from 'vue';
import { mountComposable } from '@/test-utils/mount-composable';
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
    const { frame, markCrashed, recoverAfterWrite } = setup();

    markCrashed();
    vi.advanceTimersByTime(RELOAD_DELAY);

    expect(reloadPreview).not.toHaveBeenCalled();

    recoverAfterWrite();
    vi.advanceTimersByTime(RELOAD_DELAY - 1);

    expect(reloadPreview).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(reloadPreview).toHaveBeenCalledExactlyOnceWith(frame.value);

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
