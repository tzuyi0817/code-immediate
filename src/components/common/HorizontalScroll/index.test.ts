import { fireEvent, screen } from '@testing-library/vue';
import { HorizontalScroll } from '@/components/common';
import { renderComponent } from '@/test-utils/render';

/** jsdom 不做排版，尺寸一律是 0，要自己指定內容寬度與可視寬度 */
function mockSize(scrollWidth: number, clientWidth: number) {
  const spies = [
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth),
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth),
  ];

  onTestFinished(() => spies.forEach(spy => spy.mockRestore()));
}

/** 換掉 ResizeObserver，回傳「觸發尺寸變動」的函式與被觀察的元素 */
function stubResizeObserver() {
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

function setup() {
  renderComponent(HorizontalScroll, { slots: { default: '<span>內容</span>' } });

  return { scroller: screen.getByTestId('horizontal-scroller') };
}

/** 內容超出寬度、指示條可以拖的狀態；jsdom 沒有實作 pointer capture，要自己補 */
function setupDrag() {
  const setPointerCapture = vi.fn();

  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
    configurable: true,
    value: setPointerCapture,
  });
  onTestFinished(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
  });
  mockSize(400, 100);

  return { ...setup(), setPointerCapture };
}

describe('HorizontalScroll 元件', () => {
  it('顯示內容，並隱藏瀏覽器原生的捲軸', () => {
    const { scroller } = setup();

    expect(scroller).toHaveTextContent('內容');
    expect(scroller).toHaveClass('scrollbar-none', 'overflow-x-auto');
  });

  describe('捲動指示條', () => {
    it('內容沒有超出寬度時不顯示', async () => {
      mockSize(300, 300);

      const { scroller } = setup();

      await fireEvent.scroll(scroller);

      expect(screen.queryByTestId('scroll-thumb')).not.toBeInTheDocument();
    });

    it('內容超出寬度時疊在內容上，長度是可視範圍佔全部內容的比例', async () => {
      mockSize(400, 100);
      setup();

      const thumb = await screen.findByTestId('scroll-thumb');

      expect(thumb).toHaveStyle({ width: '25%', transform: 'translateX(0%)' });
      expect(thumb).toHaveClass('absolute');
    });

    it('捲動時跟著移動', async () => {
      mockSize(400, 100);

      const { scroller } = setup();

      scroller.scrollLeft = 150;
      await fireEvent.scroll(scroller);

      expect(screen.getByTestId('scroll-thumb')).toHaveStyle({ width: '25%', transform: 'translateX(150%)' });
    });

    it('容器或內容的尺寸改變後重新量測', async () => {
      const { observed, resize } = stubResizeObserver();

      mockSize(400, 100);

      const { scroller } = setup();

      expect(observed).toEqual([scroller, screen.getByTestId('horizontal-scroll-content')]);
      expect(await screen.findByTestId('scroll-thumb')).toBeInTheDocument();

      mockSize(80, 100);
      resize();

      await expect.poll(() => screen.queryByTestId('scroll-thumb')).not.toBeInTheDocument();
    });
  });

  describe('拖動指示條', () => {
    it('依指示條移動的距離等比例捲動內容', async () => {
      const { scroller, setPointerCapture } = setupDrag();
      const thumb = await screen.findByTestId('scroll-thumb');

      await fireEvent.pointerDown(thumb, { button: 0, pointerId: 1, clientX: 10 });
      await fireEvent.pointerMove(thumb, { pointerId: 1, clientX: 30 });

      // 可視範圍是內容的 1/4，指示條移動 20px 等於內容捲動 80px
      expect(scroller.scrollLeft).toBe(80);
      expect(setPointerCapture).toHaveBeenCalledExactlyOnceWith(1);

      await fireEvent.pointerMove(thumb, { pointerId: 1, clientX: 20 });
      expect(scroller.scrollLeft).toBe(40);
    });

    it('從目前的捲動位置接著拖', async () => {
      const { scroller } = setupDrag();
      const thumb = await screen.findByTestId('scroll-thumb');

      scroller.scrollLeft = 100;
      await fireEvent.pointerDown(thumb, { button: 0, pointerId: 1, clientX: 50 });
      await fireEvent.pointerMove(thumb, { pointerId: 1, clientX: 60 });

      expect(scroller.scrollLeft).toBe(140);
    });

    it('放開之後移動滑鼠不再捲動', async () => {
      const { scroller } = setupDrag();
      const thumb = await screen.findByTestId('scroll-thumb');

      await fireEvent.pointerDown(thumb, { button: 0, pointerId: 1, clientX: 10 });
      await fireEvent.pointerMove(thumb, { pointerId: 1, clientX: 30 });
      await fireEvent.pointerUp(thumb, { pointerId: 1 });
      await fireEvent.pointerMove(thumb, { pointerId: 1, clientX: 90 });

      expect(scroller.scrollLeft).toBe(80);
    });

    it('拖動期間指示條保持顯示，放開後恢復', async () => {
      setupDrag();

      const thumb = await screen.findByTestId('scroll-thumb');

      await fireEvent.pointerDown(thumb, { button: 0, pointerId: 1, clientX: 10 });
      expect(thumb).toHaveClass('opacity-100');

      await fireEvent.pointerUp(thumb, { pointerId: 1 });
      expect(thumb).not.toHaveClass('opacity-100');
    });

    it('不是用主要按鍵按下時不拖動', async () => {
      const { scroller, setPointerCapture } = setupDrag();
      const thumb = await screen.findByTestId('scroll-thumb');

      await fireEvent.pointerDown(thumb, { button: 2, pointerId: 1, clientX: 10 });
      await fireEvent.pointerMove(thumb, { pointerId: 1, clientX: 30 });

      expect(scroller.scrollLeft).toBe(0);
      expect(setPointerCapture).not.toHaveBeenCalled();
    });
  });

  describe('滾輪', () => {
    it('垂直滾輪改成水平捲動', async () => {
      const { scroller } = setup();

      await fireEvent.wheel(scroller, { deltaY: 120 });
      expect(scroller.scrollLeft).toBe(120);

      await fireEvent.wheel(scroller, { deltaY: -50 });
      expect(scroller.scrollLeft).toBe(70);
    });

    it('水平滾動（觸控板）交給瀏覽器處理，不重複捲動', async () => {
      const { scroller } = setup();

      await fireEvent.wheel(scroller, { deltaX: 80, deltaY: 10 });

      expect(scroller.scrollLeft).toBe(0);
    });
  });
});
