import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { Pagination } from '@/components/common';
import { renderComponent } from '@/test-utils/render';
import { registerIcons } from '@/utils/register-icons';

describe('Pagination 元件', () => {
  registerIcons();

  it('顯示分頁', () => {
    renderComponent(Pagination, { props: { page: 1, pageSize: 2, total: 6 } });

    expect(screen.getByRole('button', { name: /pagination prev/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /pagination next/i })).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('點擊下一頁與上一頁按鈕', async () => {
    renderComponent(Pagination, { props: { page: 1, pageSize: 2, total: 6 } });

    expect(screen.getByText('1')).toHaveClass('active');
    await userEvent.click(screen.getByRole('button', { name: /pagination next/i }));
    expect(screen.getByText('1')).not.toHaveClass('active');
    expect(screen.getByText('2')).toHaveClass('active');
    await userEvent.click(screen.getByRole('button', { name: /pagination prev/i }));
    expect(screen.getByText('1')).toHaveClass('active');
    expect(screen.getByText('2')).not.toHaveClass('active');
  });

  it('點擊頁碼', async () => {
    renderComponent(Pagination, { props: { page: 1, pageSize: 2, total: 6 } });

    expect(screen.getByText('1')).toHaveClass('active');
    await userEvent.click(screen.getByText('3'));
    expect(screen.getByText('3')).toHaveClass('active');
    expect(screen.getByText('1')).not.toHaveClass('active');
  });

  it('點擊頁碼會 emit changePage', async () => {
    const pageSize = 2;
    const { emitted } = renderComponent(Pagination, { props: { page: 1, pageSize, total: 6 } });

    await userEvent.click(screen.getByText('3'));
    expect(emitted('change')).toBeTruthy();
    expect(emitted('change')?.[0]).toEqual([3, pageSize]);
  });

  it('點擊快速往後與往前按鈕', async () => {
    const pagerCount = 3;

    renderComponent(Pagination, { props: { page: 1, pageSize: 2, pagerCount, total: 20 } });

    await userEvent.click(screen.getByRole('listitem', { name: /next pages/i }));
    expect(screen.getByText(String(1 + pagerCount))).toHaveClass('active');
    await userEvent.click(screen.getByRole('listitem', { name: /prev pages/i }));
    expect(screen.getByText('1')).toHaveClass('active');
  });

  it('total 為 0 時顯示正確的狀態', () => {
    renderComponent(Pagination, { props: { page: 1, pageSize: 2, total: 0 } });

    expect(screen.queryByRole('button', { name: /pagination prev/i })).toHaveAttribute('disabled');
    expect(screen.queryByRole('button', { name: /pagination next/i })).toHaveAttribute('disabled');
    expect(screen.queryByText('2')).not.toBeInTheDocument();
  });

  it('在第 1 頁時顯示正確的狀態', () => {
    renderComponent(Pagination, { props: { page: 1, pageSize: 2, total: 10 } });

    expect(screen.queryByRole('button', { name: /pagination prev/i })).toHaveAttribute('disabled');
    expect(screen.queryByRole('button', { name: /pagination next/i })).not.toHaveAttribute('disabled');
  });

  it('在最後一頁時顯示正確的狀態', () => {
    const page = 5;

    renderComponent(Pagination, { props: { page, pageSize: 2, total: 10 } });

    expect(screen.getByText(String(page))).toHaveClass('active');
    expect(screen.queryByRole('button', { name: /pagination prev/i })).not.toHaveAttribute('disabled');
    expect(screen.queryByRole('button', { name: /pagination next/i })).toHaveAttribute('disabled');
  });
});
