import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import AppHeaderActions from '@/components/layout/AppHeader/src/Actions.vue';
import { DEFAULT_TITLE } from '@/constants/common';
import { STORAGE_TOKEN, useCodeContentStore, useFlagStore, useUserStore } from '@/store';
import { mockLogin, mockLogout } from '@/test-utils/mocks/user';
import { renderComponent } from '@/test-utils/render';
import { registerIcons } from '@/utils/register-icons';

describe('AppHeader/Actions 元件', () => {
  const props = { defaultTitle: DEFAULT_TITLE, title: DEFAULT_TITLE };

  registerIcons();

  it('顯示正確的內容', () => {
    renderComponent(AppHeaderActions, { props });

    expect(screen.getByRole('button', { name: /fa-bars-staggered/i })).toBeInTheDocument();
    expect(screen.getByText('ES6')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /fa-cloud-arrow-up/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /fa-gear/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /fa-file-circle-plus/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /fa-github/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /signup/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /login/i })).toBeInTheDocument();
  });

  it('開啟選單清單', async () => {
    renderComponent(AppHeaderActions, { props });

    await userEvent.click(screen.getByRole('button', { name: /fa-bars-staggered/i }));
    expect(screen.getByRole('list')).toBeInTheDocument();
  });

  describe('顯示對應的彈窗', () => {
    it('模板彈窗', async () => {
      renderComponent(AppHeaderActions, { props });

      await userEvent.click(screen.getByText('ES6'));
      expect(await screen.findByRole('heading', { name: /templates/i })).toBeInTheDocument();
    });

    it('設定彈窗', async () => {
      renderComponent(AppHeaderActions, { props });

      await userEvent.click(screen.getByRole('img', { name: /fa-gear/i }));
      expect(await screen.findByRole('heading', { name: /cdn settings/i })).toBeInTheDocument();
    });

    it('註冊彈窗', async () => {
      renderComponent(AppHeaderActions, { props });

      await userEvent.click(screen.getByRole('button', { name: /signup/i }));
      expect(await screen.findByRole('heading', { name: /sign up!/i })).toBeInTheDocument();
    });

    it('登入彈窗', async () => {
      renderComponent(AppHeaderActions, { props });

      await userEvent.click(screen.getByRole('button', { name: /login/i }));
      expect(await screen.findByRole('heading', { name: /log in!/i })).toBeInTheDocument();
    });

    it('專案彈窗', async () => {
      mockLogin();
      renderComponent(AppHeaderActions, { props });

      await userEvent.click(screen.getByRole('img', { name: /fa-sheet-plastic/i }));
      expect(await screen.findByRole('heading', { name: /projects/i })).toBeInTheDocument();
      mockLogout();
    });

    it('提醒彈窗', async () => {
      useFlagStore().setChangeCodeFlag(true);
      renderComponent(AppHeaderActions, { props });

      await userEvent.click(screen.getByRole('img', { name: /fa-file-circle-plus/i }));
      expect(await screen.findByRole('heading', { name: /remind/i })).toBeInTheDocument();
    });
  });

  describe('儲存程式碼', () => {
    it('未登入時儲存程式碼', async () => {
      renderComponent(AppHeaderActions, { props });

      await userEvent.click(screen.getByRole('img', { name: /fa-cloud-arrow-up/i }));
      expect(await screen.findByRole('heading', { name: /log in!/i })).toBeInTheDocument();
    });

    it('登入後儲存新的程式碼', async () => {
      const codeContentStore = useCodeContentStore();
      const flagStore = useFlagStore();

      mockLogin();
      flagStore.setChangeCodeFlag(true);
      renderComponent(AppHeaderActions, { props });

      await userEvent.click(screen.getByRole('img', { name: /fa-cloud-arrow-up/i }));
      expect(codeContentStore.codeId).toEqual('post123');
      expect(flagStore.isChangeCode).toBeFalsy();
      expect(screen.getByText('save code success')).toBeInTheDocument();
    });

    it('登入後更新程式碼', async () => {
      const codeContentStore = useCodeContentStore();
      const codeId = 'put123';

      mockLogin();
      codeContentStore.setCodeId(codeId);
      renderComponent(AppHeaderActions, { props });
      await userEvent.click(screen.getByRole('img', { name: /fa-cloud-arrow-up/i }));
      expect(codeContentStore.codeId).toEqual(codeId);
      expect(screen.getByText('update code success')).toBeInTheDocument();
    });
  });

  it('分享按鈕的顯示與互動', async () => {
    const codeContentStore = useCodeContentStore();
    const codeId = '123';
    const mockedWriteText = vi.fn();

    codeContentStore.setCodeId(codeId);
    renderComponent(AppHeaderActions, { props });

    /* navigator.clipboard.writeText **/
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: mockedWriteText,
      },
    });
    expect(screen.getByRole('img', { name: /fa-share/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('img', { name: /fa-share/i }));
    expect(mockedWriteText).toHaveBeenCalledTimes(1);
    expect(mockedWriteText).toHaveBeenCalledWith(location.href);
    expect(screen.getByText('Copied URL to clipboard!')).toBeInTheDocument();

    /* document.execCommand **/
    document.execCommand = mockedWriteText;
    await userEvent.click(screen.getByRole('img', { name: /fa-share/i }));
    expect(mockedWriteText).toHaveBeenCalledTimes(2);
    expect(mockedWriteText).toHaveBeenCalledWith('copy');
    expect(screen.getAllByText('Copied URL to clipboard!')).toHaveLength(2);
    vi.resetAllMocks();
  });

  it('連到 GitHub', async () => {
    renderComponent(AppHeaderActions, { props });

    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://github.com/tzuyi0817/code-immediate');
  });

  it('登出', async () => {
    const userStore = useUserStore();

    renderComponent(AppHeaderActions, { props });
    mockLogin();

    const logoutButton = await screen.findByRole('button', { name: /logout/i });

    expect(logoutButton).toBeInTheDocument();
    await userEvent.click(logoutButton);
    expect(userStore.isLogin).toBeFalsy();
    expect(localStorage.getItem(STORAGE_TOKEN)).toBeNull();
    expect(screen.getByText('successfully logout')).toBeInTheDocument();
  });
});
