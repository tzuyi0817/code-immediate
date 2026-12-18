import { effectScope } from 'vue';
import { useEntryMode } from '.';

type Mode = 'new-file' | 'rename';

/** jsdom 沒有 PointerEvent，指標狀態只看事件種類，以一般 Event 代替 */
function dispatch(type: string, target: EventTarget = document) {
  target.dispatchEvent(new Event(type));
}

describe('useEntryMode', () => {
  let scope = effectScope();

  function setup() {
    const entryMode = scope.run(() => useEntryMode<Mode>());

    if (!entryMode) throw new Error('useEntryMode 尚未初始化');

    return entryMode;
  }

  beforeEach(() => {
    scope = effectScope();
    vi.useFakeTimers();
  });

  afterEach(() => {
    // 指標狀態是整頁共用的，放開以免影響下一個測試
    dispatch('pointerup');
    scope.stop();
    vi.useRealTimers();
  });

  it('切換模式立即生效並清掉錯誤；每次開啟都換一個 key，同一個模式再開一次也會重新掛載', () => {
    const { mode, error, openKey, setMode } = setup();

    setMode('new-file');

    const firstKey = openKey.value;

    error.value = 'already-exists';
    setMode('new-file');

    expect(mode.value).toBe('new-file');
    expect(error.value).toBeNull();
    expect(openKey.value).not.toBe(firstKey);

    const openedKey = openKey.value;

    setMode(null);

    expect(openKey.value).toBe(openedKey);
  });

  it('沒有按著指標時失焦（例如按 Tab），在這個事件處理完之後關閉', async () => {
    const { mode, setMode, closeAfterPointer } = setup();

    setMode('new-file');
    closeAfterPointer();

    expect(mode.value).toBe('new-file');

    await vi.advanceTimersByTimeAsync(0);

    expect(mode.value).toBeNull();
  });

  it('按著指標造成的失焦，等放開、這次點擊處理完之後才關閉', async () => {
    const { mode, setMode, closeAfterPointer } = setup();

    setMode('new-file');
    dispatch('pointerdown');
    closeAfterPointer();
    await vi.advanceTimersByTimeAsync(1000);

    // 按住多久都還開著，下方各列不會在放開前上移
    expect(mode.value).toBe('new-file');

    dispatch('pointerup');

    expect(mode.value).toBe('new-file');

    await vi.advanceTimersByTimeAsync(0);

    expect(mode.value).toBeNull();
  });

  it.each([
    ['點了另一個新增按鈕', (entryMode: ReturnType<typeof useEntryMode<Mode>>) => entryMode.setMode('rename')],
    ['點回輸入框', (entryMode: ReturnType<typeof useEntryMode<Mode>>) => entryMode.keepOpen()],
  ])('關閉前%s，不會被關掉', async (_label, act) => {
    const entryMode = setup();

    entryMode.setMode('new-file');
    dispatch('pointerdown');
    entryMode.closeAfterPointer();
    act(entryMode);
    dispatch('pointerup');
    await vi.advanceTimersByTimeAsync(0);

    expect(entryMode.mode.value).not.toBeNull();
  });

  it.each([
    ['右鍵選單', () => dispatch('contextmenu')],
    ['開始拖曳', () => dispatch('dragstart')],
    ['視窗失去焦點', () => dispatch('blur', globalThis)],
  ])('按下後沒有收到放開（%s吞掉了），之後用 Tab 失焦仍會關閉', async (_label, reset) => {
    const { mode, setMode, closeAfterPointer } = setup();

    dispatch('pointerdown');
    reset();
    setMode('new-file');
    closeAfterPointer();
    await vi.advanceTimersByTimeAsync(0);

    expect(mode.value).toBeNull();
  });
});
