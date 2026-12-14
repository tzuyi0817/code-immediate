import userEvent from '@testing-library/user-event';
import { screen, waitFor, within } from '@testing-library/vue';
import { mockAnimation } from '@/test-utils/mocks/animation';
import { renderComponent } from '@/test-utils/render';
import { registerIcons } from '@/utils/register-icons';
import TemplateMenu from './index.vue';
import type { ProjectTemplate } from '../../template';

interface SetupProps {
  current?: ProjectTemplate | null;
  isDirty?: boolean;
  disabled?: boolean;
}

function setup({ current = 'ES6', isDirty = false, disabled = false }: SetupProps = {}) {
  return { ...renderComponent(TemplateMenu, { props: { current, isDirty, disabled } }), user: userEvent.setup() };
}

function getMenu() {
  return screen.getByRole('group', { name: 'Templates' });
}

const QUESTION = 'Replace the project with the React template?';

/** 彈窗的內容在關閉動畫結束後才移除 */
async function expectPopupClosed() {
  mockAnimation.onfinish();

  await waitFor(() => expect(screen.queryByText(QUESTION)).not.toBeInTheDocument());
}

describe('TemplateMenu', () => {
  registerIcons();

  it('列出所有樣板，並標示目前原樣未動的那一份', () => {
    setup({ current: 'Vue' });

    const names = within(getMenu())
      .getAllByRole('button')
      .map(button => button.textContent.trim());

    expect(names).toEqual(['ES6', 'Vue', 'React', 'SolidJs', 'RxJS']);
    expect(screen.getByRole('button', { name: 'Vue', pressed: true })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(4);
  });

  it('沒有未存檔的變更時，選擇樣板直接送出 select', async () => {
    const { user, emitted } = setup();

    await user.click(screen.getByRole('button', { name: 'React' }));

    expect(emitted('select')).toEqual([['React']]);
    expect(screen.queryByText(QUESTION)).not.toBeInTheDocument();
  });

  it('選擇目前原樣未動的樣板不做任何事', async () => {
    const { user, emitted } = setup({ current: 'ES6' });

    await user.click(screen.getByRole('button', { name: 'ES6' }));

    expect(emitted('select')).toBeUndefined();
  });

  it('有未存檔的變更時先以彈窗確認，確認後才送出 select', async () => {
    const { user, emitted } = setup({ current: null, isDirty: true });

    await user.click(screen.getByRole('button', { name: 'React' }));

    expect(await screen.findByText(QUESTION)).toBeInTheDocument();
    expect(screen.getByText('Your unsaved changes will be lost.')).toBeInTheDocument();
    expect(emitted('select')).toBeUndefined();

    await user.click(screen.getByRole('button', { name: 'Replace' }));

    expect(emitted('select')).toEqual([['React']]);
    await expectPopupClosed();
  });

  it('取消確認時不送出 select，並關閉彈窗', async () => {
    const { user, emitted } = setup({ current: null, isDirty: true });

    await user.click(screen.getByRole('button', { name: 'React' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(emitted('select')).toBeUndefined();
    await expectPopupClosed();
  });

  it('以彈窗的關閉鈕關閉等同取消', async () => {
    const { user, emitted } = setup({ current: null, isDirty: true });

    await user.click(screen.getByRole('button', { name: 'React' }));
    await user.click(await screen.findByRole('img', { name: /fa-xmark/i }));

    expect(emitted('select')).toBeUndefined();
    await expectPopupClosed();
  });

  it('停用時不能選擇樣板', () => {
    setup({ disabled: true });

    for (const button of within(getMenu()).getAllByRole('button')) {
      expect(button).toBeDisabled();
    }
  });
});
