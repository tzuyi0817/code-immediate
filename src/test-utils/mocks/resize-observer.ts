/**
 * jsdom 沒有版面，尺寸的變化由測試自己觸發：換掉 ResizeObserver，
 * 回傳「觸發尺寸變動」的函式與被觀察的元素；測試結束時自動還原。
 */
export function stubResizeObserver() {
  const Original = ResizeObserver;
  const callbacks: (() => void)[] = [];
  const observed: Element[] = [];

  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        callbacks.push(callback);
      }

      observe(element: Element) {
        observed.push(element);
      }

      disconnect() {}
    },
  );
  onTestFinished(() => {
    vi.stubGlobal('ResizeObserver', Original);
  });

  return { observed, resize: () => callbacks.forEach(callback => callback()) };
}
