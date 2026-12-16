import { useFlagStore } from '@/store';
import type { DragOffset } from '@/types/drag';

export function useDrag(dragCallback: (offset: DragOffset) => void) {
  const flagStore = useFlagStore();
  const drag = {
    viewportWidth: 0,
    viewportHeight: 0,
  };

  function startDrag() {
    flagStore.setDragFlag(true);
    drag.viewportWidth = innerWidth;
    drag.viewportHeight = innerHeight;
    document.addEventListener('mousemove', dragging);
    document.addEventListener('mouseup', endDrag);
  }

  function dragging(event: MouseEvent) {
    if (!flagStore.isStartDrag) return;

    const { movementX, movementY } = event;
    const { viewportWidth, viewportHeight } = drag;

    dragCallback({
      x: movementX / viewportWidth,
      y: movementY / viewportHeight,
    });
  }

  function endDrag() {
    flagStore.setDragFlag(false);
    document.removeEventListener('mousemove', dragging);
    document.removeEventListener('mouseup', endDrag);
  }

  return {
    startDrag,
    dragging,
    endDrag,
  };
}
