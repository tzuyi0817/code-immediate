import userEvent from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { ConsoleView, type ConsoleMessage } from '@/components/common';
import { renderComponent } from '@/test-utils/render';
import { registerIcons } from '@/utils/register-icons';

describe('ConsoleView 元件', () => {
  const renderView = (messages: ConsoleMessage[] = []) => {
    return renderComponent(ConsoleView, { props: { messages } });
  };

  registerIcons();

  it('顯示指令輸入列', () => {
    renderView();

    expect(screen.getByRole('img', { name: /fa-angle-down/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('依序顯示每一則訊息，並以類型作為樣式', () => {
    renderView([
      { type: 'log', html: 'first' },
      { type: 'warn', html: 'second' },
      { type: 'error', text: 'third' },
    ]);

    expect(screen.getByText('first')).toHaveClass('console-message', 'log');
    expect(screen.getByText('second')).toHaveClass('console-message', 'warn');
    expect(screen.getByText('third')).toHaveClass('console-message', 'error');
    expect(screen.getByText('first').compareDocumentPosition(screen.getByText('third'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('html 的內容以 HTML 呈現', () => {
    renderView([{ type: 'log', html: '<span class="number">123</span>' }]);

    expect(screen.getByText('123')).toHaveClass('number');
  });

  it('text 的內容以純文字呈現', () => {
    const text = '<span class="number">123</span>';

    renderView([{ type: 'echo', text }]);

    expect(screen.getByText(text)).toHaveClass('console-message', 'echo');
  });

  it('不認得的類型只套用基本樣式', () => {
    renderView([{ type: 'dir', html: 'another' }]);

    const message = screen.getByText('another');

    expect(message).toHaveClass('console-message');
    expect(message).not.toHaveClass('dir');
  });

  it('按下 Enter 送出去除前後空白的指令並清空輸入列', async () => {
    const { emitted } = renderView();
    const commandLine = screen.getByRole('textbox');

    await userEvent.type(commandLine, '  console.log(123)  {enter}');

    expect(emitted('command')).toEqual([['console.log(123)']]);
    expect(commandLine).toHaveValue('');
  });

  // user-event 不支援輸入法組字，以 fireEvent 派送組字中的按鍵
  it.each([
    ['組字中', { isComposing: true }],
    ['Safari 剛結束組字', { keyCode: 229 }],
  ])('輸入法選字時按 Enter 不送出指令，也保留輸入的內容：%s', async (_name, init) => {
    const { emitted } = renderView();
    const commandLine = screen.getByRole('textbox');

    await userEvent.type(commandLine, '測試');
    await fireEvent.keyDown(commandLine, { key: 'Enter', ...init });

    expect(emitted('command')).toBeUndefined();
    expect(commandLine).toHaveValue('測試');

    await userEvent.type(commandLine, '{enter}');

    expect(emitted('command')).toEqual([['測試']]);
  });

  it('有不能執行指令的原因時，輸入列唯讀並顯示原因，已輸入的內容留著；原因消失後恢復', async () => {
    const reason = 'Preview is not running';
    const { emitted, rerender } = renderView();
    const commandLine = screen.getByRole('textbox');

    await userEvent.type(commandLine, 'draft');
    await rerender({ disabledReason: reason });
    await userEvent.type(commandLine, ' more{enter}');

    expect(commandLine).toHaveAttribute('readonly');
    // 輸入列有文字時 placeholder 不會顯示，所以原因要是另外看得見的文字
    expect(screen.getByText(reason)).toBeVisible();
    expect(commandLine).toHaveAccessibleDescription(reason);
    expect(commandLine).toHaveValue('draft');
    expect(emitted('command')).toBeUndefined();

    await rerender({ disabledReason: undefined });
    await userEvent.type(commandLine, '{enter}');

    expect(commandLine).not.toHaveAttribute('readonly');
    expect(emitted('command')).toEqual([['draft']]);
  });

  it('新增訊息後捲動到最底', async () => {
    const { rerender } = renderView([{ type: 'log', html: 'first' }]);
    const scroller = screen.getByRole('log');

    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 480 });
    await rerender({
      messages: [
        { type: 'log', html: 'first' },
        { type: 'log', html: 'second' },
      ],
    });

    await vi.waitFor(() => expect(scroller.scrollTop).toBe(480));
  });

  it('訊息數量不變（滿額後汰舊換新）時一樣捲動到最底', async () => {
    const second: ConsoleMessage = { type: 'log', html: 'second' };
    const { rerender } = renderView([{ type: 'log', html: 'first' }, second]);
    const scroller = screen.getByRole('log');

    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 480 });
    await rerender({ messages: [second, { type: 'log', html: 'third' }] });

    await vi.waitFor(() => expect(scroller.scrollTop).toBe(480));
  });

  it('前面的訊息被移除時，留下的訊息沿用原本的元素，不重新產生', async () => {
    const second: ConsoleMessage = { type: 'log', html: 'second' };
    const { rerender } = renderView([{ type: 'log', html: 'first' }, second]);
    const element = screen.getByText('second');

    await rerender({ messages: [second, { type: 'log', html: 'third' }] });

    expect(screen.getByText('second')).toBe(element);
    expect(screen.queryByText('first')).not.toBeInTheDocument();
  });
});
