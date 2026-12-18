import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import AppHeaderMenu from '@/components/layout/AppHeader/src/Menu.vue';
import { renderComponent } from '@/test-utils/render';
import { registerIcons } from '@/utils/register-icons';

describe('AppHeader/Menu 元件', () => {
  registerIcons();

  it('顯示正確的內容', async () => {
    renderComponent(AppHeaderMenu, { props: { isLogin: false, codeId: '', modelValue: true } });

    expect(screen.getByText(/save/i)).toBeInTheDocument();
    expect(screen.getByText(/settings/i)).toBeInTheDocument();
    expect(screen.queryByText(/projects/i)).not.toBeInTheDocument();
    expect(screen.getByText(/new project/i)).toBeInTheDocument();
    expect(screen.queryByText(/share/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /fa-github github/i })).toBeInTheDocument();
  });

  it('登入後顯示正確的內容', async () => {
    renderComponent(AppHeaderMenu, { props: { isLogin: true, codeId: '', modelValue: true } });

    expect(screen.getByText(/projects/i)).toBeInTheDocument();
  });

  it('有 codeId 時顯示正確的內容', async () => {
    renderComponent(AppHeaderMenu, { props: { isLogin: false, codeId: '123', modelValue: true } });

    expect(screen.getByText(/share/i)).toBeInTheDocument();
  });

  it('發出事件', async () => {
    const { emitted } = renderComponent(AppHeaderMenu, { props: { isLogin: true, codeId: '123', modelValue: true } });

    await userEvent.click(screen.getByText(/save/i));
    expect(emitted()).toHaveProperty('saveCode');

    await userEvent.click(screen.getByText(/settings/i));
    expect(emitted()).toHaveProperty('toggleSettingsPop');

    await userEvent.click(screen.getByText(/projects/i));
    expect(emitted()).toHaveProperty('toggleProjectsPop');

    await userEvent.click(screen.getByText(/new project/i));
    expect(emitted()).toHaveProperty('createNewProject');

    await userEvent.click(screen.getByText(/share/i));
    expect(emitted()).toHaveProperty('shareLink');
  });

  it('檢查 GitHub 連結', async () => {
    renderComponent(AppHeaderMenu, { props: { isLogin: false, codeId: '', modelValue: true } });

    const link = screen.getByRole('link', { name: /fa-github github/i });

    expect(link).toHaveAttribute('href', 'https://github.com/tzuyi0817/code-immediate');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
