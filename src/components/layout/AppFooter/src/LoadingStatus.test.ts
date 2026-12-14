import { screen } from '@testing-library/vue';
import LoadingStatus from '@/components/layout/AppFooter/src/LoadingStatus.vue';
import { useFlagStore } from '@/store';
import { renderComponent } from '@/test-utils/render';
import { sleep } from '@/utils/common';
import { registerIcons } from '@/utils/register-icons';

describe('AppFooter/LoadingStatus 元件', () => {
  const flagStore = useFlagStore();

  registerIcons();

  it('顯示載入中的內容', async () => {
    const content = 'testing loading';

    renderComponent(LoadingStatus);
    flagStore.setLoading({ type: content, isOpen: true });
    expect(await screen.findByText(content)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'fa-spinner' })).toBeInTheDocument();
  });

  it('顯示完成的內容，1 秒後自動消失', async () => {
    const content = 'testing tick content';

    renderComponent(LoadingStatus);
    flagStore.setLoading({ type: content, isOpen: true });
    await sleep();
    flagStore.setLoading({ type: content, isOpen: false });
    expect(await screen.findByText(content)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'fa-check' })).toBeInTheDocument();
    await sleep(1000);
    expect(screen.queryByRole('img', { name: 'fa-check' })).toBeNull();
  });

  it('顯示錯誤的內容', async () => {
    const content = 'testing error';

    renderComponent(LoadingStatus);
    flagStore.setLoading({ type: content, isOpen: true });
    await sleep();
    flagStore.setLoading({ type: content, isOpen: false });
    expect(await screen.findByText(content)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'fa-xmark' })).toBeInTheDocument();
  });
});
