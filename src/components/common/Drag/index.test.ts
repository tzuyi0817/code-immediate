import { fireEvent, screen } from '@testing-library/vue';
import { Drag } from '@/components/common';
import { useFlagStore } from '@/store';
import { renderComponent } from '@/test-utils/render';

describe('Drag 元件', () => {
  it('顯示正確的內容', () => {
    renderComponent(Drag, { props: { direction: 'x' } });

    expect(screen.getByTitle('drag')).toBeInTheDocument();
  });

  it('水平拖曳，typeC 為 next', async () => {
    renderComponent(Drag, {
      props: {
        direction: 'x',
        dragA: '33.3%',
        dragB: '33.3%',
        dragC: '33.3%',
        typeC: 'next',
      },
    });
    const drag = screen.getByTitle('drag');
    const flagStore = useFlagStore();

    await fireEvent.mouseDown(drag);
    expect(flagStore.isStartDrag).toBeTruthy();
    await fireEvent.mouseMove(document, { clientX: 0, clientY: 20 });
    await fireEvent.mouseUp(document, { clientX: 0, clientY: 20 });
    expect(flagStore.isStartDrag).toBeFalsy();
  });

  it('水平拖曳，typeC 為 previous', async () => {
    renderComponent(Drag, {
      props: {
        direction: 'x',
        dragA: '33.3%',
        dragB: '33.3%',
        dragC: '33.3%',
        typeC: 'previous',
      },
    });
    const drag = screen.getByTitle('drag');
    const flagStore = useFlagStore();

    await fireEvent.mouseDown(drag);
    expect(flagStore.isStartDrag).toBeTruthy();
    await fireEvent.mouseMove(document, { clientX: 0, clientY: 20 });
    await fireEvent.mouseUp(document, { clientX: 0, clientY: 20 });
    expect(flagStore.isStartDrag).toBeFalsy();
  });

  it('水平拖曳', async () => {
    renderComponent(Drag, {
      props: {
        direction: 'x',
        dragA: '30vw',
        dragB: '30vw',
        unit: 'vw',
      },
    });
    const drag = screen.getByTitle('drag');
    const flagStore = useFlagStore();

    await fireEvent.mouseDown(drag);
    expect(flagStore.isStartDrag).toBeTruthy();
    await fireEvent.mouseMove(document, { clientX: 0, clientY: 20 });
    await fireEvent.mouseUp(document, { clientX: 0, clientY: 20 });
    expect(flagStore.isStartDrag).toBeFalsy();
  });

  it('垂直拖曳', async () => {
    renderComponent(Drag, {
      props: {
        direction: 'y',
        dragB: '30vh',
        unit: 'vh',
      },
    });
    const drag = screen.getByTitle('drag');
    const flagStore = useFlagStore();

    await fireEvent.mouseDown(drag);
    expect(flagStore.isStartDrag).toBeTruthy();
    await fireEvent.mouseMove(document, { clientX: 0, clientY: 20 });
    await fireEvent.mouseUp(document, { clientX: 0, clientY: 20 });
    expect(flagStore.isStartDrag).toBeFalsy();
  });

  it('thin 時改用細分隔線的樣式', () => {
    renderComponent(Drag, { props: { direction: 'x', thin: true } });

    const drag = screen.getByTitle('drag');

    expect(drag).toHaveClass('bg-divider', 'w-1', 'cursor-col-resize');
    expect(drag).not.toHaveClass('code-drag');
  });

  it.each([
    { direction: 'x', expanded: 'after:-inset-x-[3px]', flush: 'after:inset-y-0' },
    { direction: 'y', expanded: 'after:-inset-y-[3px]', flush: 'after:inset-x-0' },
  ] as const)('thin 的可點擊範圍只往線的兩側擴，不沿著線凸出容器（$direction）', ({ direction, expanded, flush }) => {
    renderComponent(Drag, { props: { direction, thin: true } });

    expect(screen.getByTitle('drag')).toHaveClass(expanded, flush);
  });
});
