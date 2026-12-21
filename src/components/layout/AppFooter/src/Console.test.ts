import userEvent from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { ref } from 'vue';
import Console from '@/components/layout/AppFooter/src/Console.vue';
import { renderComponent } from '@/test-utils/render';
import { registerIcons } from '@/utils/register-icons';

describe('AppFooter/Console 元件', () => {
  const renderOptions = {
    props: { isShowConsole: true, previewWidth: '66.7vw' },
  };

  const sendMessage = async (type: string | undefined, html: string) => {
    const messageEvent = new MessageEvent('message', {
      data: { type, html },
      origin: '*',
    });

    await fireEvent(globalThis as unknown as Window, messageEvent);
  };

  registerIcons();

  it('顯示正確的內容', () => {
    renderComponent(Console, renderOptions);

    expect(screen.getByText('Console')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /clear/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /x/i })).toBeInTheDocument();
  });

  it('把輸入的指令送進預覽的 iframe', async () => {
    const postMessage = vi.fn();

    renderComponent(Console, {
      ...renderOptions,
      provide: { iframeRef: ref({ contentWindow: { postMessage } }) },
    });

    await userEvent.type(screen.getByRole('textbox'), 'console.log(123){enter}');

    expect(postMessage).toHaveBeenCalledWith({ type: 'command', value: 'console.log(123)' }, '*');
  });

  describe('接收訊息', () => {
    it('echo 訊息以純文字呈現', async () => {
      renderComponent(Console, renderOptions);

      const command = '<span class="number">123</span>';

      await sendMessage('echo', command);
      expect(await screen.findByText(command)).toBeInTheDocument();
    });

    it('log 訊息以 HTML 呈現', async () => {
      renderComponent(Console, renderOptions);

      await sendMessage('log', '<span class="number">123456789</span>');
      expect(await screen.findByText('123456789')).toBeInTheDocument();
    });

    it('warn 訊息', async () => {
      renderComponent(Console, renderOptions);

      const message = 'receive warn message';

      await sendMessage('warn', message);
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveClass('warn');
    });

    it('error 訊息', async () => {
      renderComponent(Console, renderOptions);

      const message = 'receive error message';

      await sendMessage('error', message);
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getAllByRole('alert')[1]).toHaveClass('error');
    });

    it('沒有類型的訊息不顯示', async () => {
      renderComponent(Console, renderOptions);

      const message = 'no message';

      await sendMessage(undefined, message);
      expect(screen.queryByText('no message')).not.toBeInTheDocument();
    });
  });

  it('清除 console 訊息', async () => {
    renderComponent(Console, renderOptions);

    const message = 'echo-message';

    await sendMessage('echo', message);
    expect(await screen.findByText(message)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /clear/i }));
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });
});
