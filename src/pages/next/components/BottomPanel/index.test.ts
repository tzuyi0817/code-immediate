import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { renderComponent } from '@/test-utils/render';
import BottomPanel from './index.vue';

const TABS = [
  { id: 'terminal', label: 'Terminal' },
  { id: 'output', label: 'Output' },
];

function setup(active = 'terminal') {
  const view = renderComponent(BottomPanel, {
    props: { tabs: TABS, active },
    slots: { terminal: '<p>terminal content</p>', output: '<p>output content</p>' },
  });

  return { ...view, user: userEvent.setup() };
}

describe('BottomPanel', () => {
  it('列出所有分頁，並標示作用中的那一個', () => {
    setup();

    expect(screen.getByRole('tab', { name: 'Terminal' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Output' })).toHaveAttribute('aria-selected', 'false');
  });

  it('只顯示作用中分頁的內容', () => {
    setup('output');

    expect(screen.getByRole('tabpanel', { name: 'Output' })).toHaveTextContent('output content');
    expect(screen.getByText('terminal content')).not.toBeVisible();
  });

  it('非作用中的分頁內容留在畫面上不卸載，切回來時狀態還在', () => {
    setup();

    expect(screen.getByText('output content')).toBeInTheDocument();
    expect(screen.getByText('output content')).not.toBeVisible();
  });

  it('點選分頁時通知切換', async () => {
    const { user, emitted } = setup();

    await user.click(screen.getByRole('tab', { name: 'Output' }));

    expect(emitted('update:active')).toEqual([['output']]);
  });
});
