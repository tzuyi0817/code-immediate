import { createApp } from 'vue';
import { stubResizeObserver } from '@/test-utils/mocks/resize-observer';
import { FakeTerminal } from '@/test-utils/mocks/xterm';
import { useXterm } from '.';

vi.mock('@xterm/xterm', async () => ({ Terminal: (await import('@/test-utils/mocks/xterm')).FakeTerminal }));
vi.mock('@xterm/addon-fit', async () => ({ FitAddon: (await import('@/test-utils/mocks/xterm')).FakeFitAddon }));

/** jsdom 的元素大小一律是 0，以指定的大小模擬看得到或被藏起來的容器 */
function createElement(size: { width: number; height: number }) {
  const element = document.createElement('div');

  Object.defineProperties(element, {
    clientWidth: { get: () => size.width },
    clientHeight: { get: () => size.height },
  });

  return element;
}

function setup() {
  const { resize } = stubResizeObserver();
  let composable: ReturnType<typeof useXterm> | undefined;

  const app = createApp({
    setup() {
      composable = useXterm();

      return () => null;
    },
  });

  app.mount(document.createElement('div'));

  if (!composable) throw new Error('useXterm 尚未初始化');

  const fake = FakeTerminal.latest;
  const [[fitAddon]] = fake.loadAddon.mock.calls;

  return { ...composable, app, fake, fitAddon, resize };
}

describe('useXterm', () => {
  afterEach(() => {
    FakeTerminal.reset();
  });

  it('掛載時把終端機畫到元素上，並依它的大小排版', () => {
    const { mount, fake, fitAddon } = setup();
    const element = createElement({ width: 800, height: 240 });

    mount(element);

    expect(fake.open).toHaveBeenCalledExactlyOnceWith(element);
    expect(fitAddon.fit).toHaveBeenCalledTimes(1);
  });

  it('元素大小改變時重新排版', () => {
    const { mount, fitAddon, resize } = setup();
    const size = { width: 800, height: 240 };

    mount(createElement(size));
    size.height = 400;
    resize();

    expect(fitAddon.fit).toHaveBeenCalledTimes(2);
  });

  it('元素被藏起來（大小為 0）時不排版，重新顯示後才排', () => {
    const { mount, fitAddon, resize } = setup();
    const size = { width: 0, height: 0 };

    mount(createElement(size));
    resize();
    expect(fitAddon.fit).not.toHaveBeenCalled();

    size.width = 800;
    size.height = 240;
    resize();
    expect(fitAddon.fit).toHaveBeenCalledTimes(1);
  });

  it('元件卸載時釋放終端機', () => {
    const { app, fake } = setup();

    app.unmount();

    expect(fake.dispose).toHaveBeenCalledTimes(1);
  });
});
