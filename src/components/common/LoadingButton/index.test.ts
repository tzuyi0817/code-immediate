import { screen } from '@testing-library/vue';
import { LoadingButton } from '@/components/common';
import { renderComponent } from '@/test-utils/render';
import { registerIcons } from '@/utils/register-icons';

describe('LoadingButton 元件', () => {
  registerIcons();

  it('顯示按鈕', () => {
    renderComponent(LoadingButton, { props: { isLoading: false }, slots: { default: 'submit' } });

    expect(screen.getByText('submit')).toBeInTheDocument();
  });

  it('顯示載入中狀態的按鈕', () => {
    renderComponent(LoadingButton, { props: { isLoading: true }, slots: { default: 'loading' } });

    expect(screen.getByRole('button')).toHaveAttribute('disabled');
    expect(screen.getByRole('img', { name: /fa-spinner/i })).toBeInTheDocument();
    expect(screen.getByText('loading')).toBeInTheDocument();
  });

  it('顯示停用狀態的按鈕', () => {
    renderComponent(LoadingButton, { props: { disabled: true }, slots: { default: 'disable' } });

    expect(screen.getByRole('button')).toHaveAttribute('disabled');
    expect(screen.getByText('disable')).toBeInTheDocument();
  });
});
