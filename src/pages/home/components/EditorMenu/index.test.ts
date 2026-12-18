import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import EditorMenu from '@/pages/home/components/EditorMenu/index.vue';
import { useCodeContentStore, useFlagStore } from '@/store';
import { renderComponent } from '@/test-utils/render';
import { sleep } from '@/utils/common';
import { registerIcons } from '@/utils/register-icons';

vi.mock('@/utils/export-zip', () => ({ exportZip: vi.fn() }));

describe('首頁 EditorMenu 元件', async () => {
  const formatText = 'Format Code';

  registerIcons();

  it('顯示正確的內容', async () => {
    renderComponent(EditorMenu, {
      props: { model: 'HTML' },
    });
    expect(screen.getByRole('button', { name: /fa-angle-down/i })).toBeInTheDocument();
  });

  it('顯示選單', async () => {
    renderComponent(EditorMenu, {
      props: { model: 'HTML' },
    });
    await userEvent.click(screen.getByRole('button', { name: /fa-angle-down/i }));
    expect(screen.getByText(formatText)).toBeInTheDocument();
    expect(screen.getByText('Export Zip')).toBeInTheDocument();
    expect(screen.getByText('Embed Local File')).toBeInTheDocument();
  });

  describe('格式化程式碼', () => {
    it('格式化成功', async () => {
      renderComponent(EditorMenu, {
        props: { model: 'HTML' },
      });

      vi.stubGlobal('prettier', {
        format: vi.fn(() => 'Hello World!'),
      });

      await userEvent.click(screen.getByRole('button', { name: /fa-angle-down/i }));
      await userEvent.click(screen.getByText(formatText));
      expect(useCodeContentStore().codeContent.HTML.content).toBe('Hello World!');
      vi.stubGlobal('prettier', void 0);
    });

    it('格式化失敗', async () => {
      renderComponent(EditorMenu, {
        props: { model: 'HTML' },
      });

      await userEvent.click(screen.getByRole('button', { name: /fa-angle-down/i }));
      await userEvent.click(screen.getByText(formatText));
      await sleep();
      expect(useFlagStore().loadingType).toBe('Code formatter error');
    });

    it('語言不支援時顯示錯誤', async () => {
      renderComponent(EditorMenu, {
        props: { model: 'Custom' },
      });

      await userEvent.click(screen.getByRole('button', { name: /fa-angle-down/i }));
      await userEvent.click(screen.getByText(formatText));
      await sleep();
      expect(useFlagStore().loadingType).toBe("This syntax isn't supported error");
    });
  });

  it('匯出程式碼', async () => {
    const module = await import('@/utils/export-zip');

    renderComponent(EditorMenu, {
      props: { model: 'HTML' },
    });

    await userEvent.click(screen.getByRole('button', { name: /fa-angle-down/i }));
    await userEvent.click(screen.getByText('Export Zip'));
    expect(module.exportZip).toHaveBeenCalled();
  });

  it('嵌入本機檔案', async () => {
    const openFilePicker = vi.spyOn(HTMLInputElement.prototype, 'click');

    renderComponent(EditorMenu, {
      props: { model: 'HTML' },
    });

    await userEvent.click(screen.getByRole('button', { name: /fa-angle-down/i }));
    await userEvent.click(screen.getByText('Embed Local File'));

    expect(openFilePicker).toHaveBeenCalledTimes(1);
    openFilePicker.mockRestore();
  });
});
