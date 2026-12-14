import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import SignUpPopup from '@/components/layout/AppHeader/src/SignUpPopup.vue';
import { STORAGE_TOKEN, useUserStore } from '@/store';
import { mockLogout } from '@/test-utils/mocks/user';
import { renderComponent } from '@/test-utils/render';
import { registerIcons } from '@/utils/register-icons';

describe('AppHeader/SignUpPopup 元件', () => {
  const CONFIRM_SECRET_TEXT = 'Confirm Password';

  registerIcons();

  it('顯示正確的內容', () => {
    renderComponent(SignUpPopup, { props: { modelValue: true } });
    expect(screen.getByRole('heading', { name: /sign up!/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'fa-xmark' })).toBeInTheDocument();
    expect(screen.getByLabelText('Account')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByLabelText(CONFIRM_SECRET_TEXT)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign up/i })).toBeInTheDocument();
  });

  it('表單欄位為必填', async () => {
    renderComponent(SignUpPopup, { props: { modelValue: true } });
    await userEvent.click(screen.getByRole('button', { name: /sign up/i }));
    expect(screen.getByLabelText('Account')).toBeInvalid();
    expect(screen.getByLabelText('Password')).toBeInvalid();
    expect(screen.getByLabelText(CONFIRM_SECRET_TEXT)).toBeInvalid();
  });

  it('密碼必須與確認密碼相同', async () => {
    renderComponent(SignUpPopup, { props: { modelValue: true } });
    await userEvent.type(screen.getByLabelText('Account'), 'root');
    await userEvent.type(screen.getByLabelText('Password'), '123');
    await userEvent.type(screen.getByLabelText(CONFIRM_SECRET_TEXT), '1234');
    await userEvent.click(screen.getByRole('button', { name: /sign up/i }));
    expect(screen.getByText('password and confirmPassword are not the same')).toBeInTheDocument();
  });

  it('註冊成功', async () => {
    const account = 'FAKE_ACCOUNT';
    const fakeSecret = 'FAKE_PASSWORD';
    const userStore = useUserStore();

    renderComponent(SignUpPopup, { props: { modelValue: true } });
    await userEvent.type(screen.getByLabelText('Account'), account);
    await userEvent.type(screen.getByLabelText('Password'), fakeSecret);
    await userEvent.type(screen.getByLabelText(CONFIRM_SECRET_TEXT), fakeSecret);
    await userEvent.click(screen.getByRole('button', { name: /sign up/i }));
    expect(userStore.user).toEqual({ account });
    expect(localStorage.getItem(STORAGE_TOKEN)).toEqual(fakeSecret);
    expect(screen.getByText('signup success')).toBeInTheDocument();
  });

  it('註冊失敗', async () => {
    const account = 'FAKE_ACCOUNT';
    const fakeSecret = 'PASSWORD';
    const userStore = useUserStore();

    mockLogout();
    renderComponent(SignUpPopup, { props: { modelValue: true } });
    await userEvent.type(screen.getByLabelText('Account'), account);
    await userEvent.type(screen.getByLabelText('Password'), fakeSecret);
    await userEvent.type(screen.getByLabelText(CONFIRM_SECRET_TEXT), fakeSecret);
    await userEvent.click(screen.getByRole('button', { name: /sign up/i }));
    expect(userStore.isLogin).toBeFalsy();
    expect(screen.getByText('account already exists')).toBeInTheDocument();
  });
});
