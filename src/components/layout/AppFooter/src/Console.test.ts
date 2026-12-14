import userEvent from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { Preview } from '@/components/common';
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
    expect(screen.getByRole('img', { name: /fa-angle-down/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('執行輸入的指令', async () => {
    renderComponent(Console, renderOptions);
    renderComponent(Preview);

    const commandLine = screen.getByRole('textbox');

    await userEvent.type(commandLine, 'console.log(123)');
    await userEvent.keyboard('{enter}{/enter}');

    expect(commandLine).toHaveValue('');
  });

  describe('接收訊息', () => {
    it('echo 訊息', async () => {
      renderComponent(Console, renderOptions);

      await sendMessage('echo', 'echo');
      expect(await screen.findByText('echo')).toBeInTheDocument();
    });

    it('log 訊息', async () => {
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

    it('其他類型的訊息', async () => {
      renderComponent(Console, renderOptions);

      const message = 'another message';

      await sendMessage('dir', message);
      expect(await screen.findByText(message)).toBeInTheDocument();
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
