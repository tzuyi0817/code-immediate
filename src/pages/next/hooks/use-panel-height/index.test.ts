import { mountComposable } from '@/test-utils/mount-composable';
import { HEIGHT_UNIT, MIN_PANEL_HEIGHT, PANEL_LIMIT, usePanelHeight } from '.';

/** 模擬使用者調整瀏覽器視窗的高度 */
function resizeWindow(height: number) {
  vi.stubGlobal('innerHeight', height);
  dispatchEvent(new Event('resize'));
}

function setup(height: number) {
  vi.stubGlobal('innerHeight', height);

  const { result: panelHeight, app } = mountComposable(() => usePanelHeight());
  /** 目前的高度換算成 px */
  const toPixels = () => (Number(panelHeight.value.replace(HEIGHT_UNIT, '')) / 100) * innerHeight;

  return { panelHeight, app, toPixels };
}

describe('usePanelHeight', () => {
  const originalInnerHeight = innerHeight;

  afterEach(() => {
    vi.stubGlobal('innerHeight', originalInnerHeight);
  });

  it('預設佔視窗高度的三成', () => {
    const { panelHeight } = setup(1000);

    expect(panelHeight.value).toBe('30vh');
  });

  it('拖得比最小高度還低時，記錄的就是最小高度', () => {
    const { panelHeight, toPixels } = setup(600);

    panelHeight.value = '12vh';

    expect(toPixels()).toBeCloseTo(MIN_PANEL_HEIGHT);

    // 視窗變高後仍是當時的比例，而不是被擋下的 12vh
    resizeWindow(1200);

    expect(toPixels()).toBeCloseTo(MIN_PANEL_HEIGHT * 2);
  });

  it('視窗矮到最小高度超過上限時拖過，視窗恢復後不超過上限', () => {
    const { panelHeight } = setup(170);

    panelHeight.value = '60vh';
    resizeWindow(900);

    expect(panelHeight.value).toBe(`${PANEL_LIMIT.max}vh`);
  });

  it('視窗變矮後高度不低於最小高度，變回來時恢復原本的比例', () => {
    const { panelHeight, toPixels } = setup(1000);

    panelHeight.value = '15vh';
    resizeWindow(500);

    expect(toPixels()).toBeCloseTo(MIN_PANEL_HEIGHT);

    resizeWindow(1000);

    expect(panelHeight.value).toBe('15vh');
  });

  it('卸載後不再監聽視窗大小', () => {
    const { panelHeight, app } = setup(1000);

    app.unmount();
    resizeWindow(200);

    expect(panelHeight.value).toBe('30vh');
  });
});
