import { createPinia, setActivePinia } from 'pinia';
import { useDrag } from '.';

describe('useDrag', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('位移以瀏覽器視窗的寬高換算比例，視窗比螢幕小時分隔線仍跟著游標', () => {
    // 螢幕 2000×1200，視窗只開一半大小
    vi.spyOn(screen, 'width', 'get').mockReturnValue(2000);
    vi.spyOn(screen, 'height', 'get').mockReturnValue(1200);
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 600);

    const onDrag = vi.fn();
    const { startDrag, endDrag } = useDrag(onDrag);

    startDrag();
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: 100, movementY: 60 }));
    endDrag();

    expect(onDrag).toHaveBeenCalledWith({ x: 0.1, y: 0.1 });
  });
});
