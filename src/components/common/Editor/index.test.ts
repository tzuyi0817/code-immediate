import { screen } from '@testing-library/vue';
import { nextTick } from 'vue';
import { Editor } from '@/components/common';
import LoadingStatus from '@/components/layout/AppFooter/src/LoadingStatus.vue';
import { setupTestEnvironmentLanguage } from '@/monaco';
import { useCodeContentStore, useFlagStore } from '@/store';
import { renderComponent } from '@/test-utils/render';
import { registerIcons } from '@/utils/register-icons';

describe('Editor 元件', async () => {
  registerIcons();
  await setupTestEnvironmentLanguage();

  it('顯示編輯器', async () => {
    renderComponent(Editor, { props: { model: 'HTML' } });

    expect(screen.getByLabelText(/code-editor/)).toBeInTheDocument();
    expect(screen.getByLabelText(/code-editor/).dataset.modeId).toMatch('html');
  });

  it('切換成 markdown 語言', async () => {
    const codeContentStore = useCodeContentStore();

    renderComponent(Editor, { props: { model: 'HTML' } });
    codeContentStore.setCodeLanguage({ type: 'HTML', language: 'Markdown' });
    await nextTick();
    expect(screen.getByLabelText(/code-editor/).dataset.modeId).toMatch('markdown');
    codeContentStore.setCodeTemplate('Vue');
  });

  it('顯示 Vue 模板的編輯器', async () => {
    renderComponent(Editor, { props: { model: 'VUE' } });
    expect(screen.getByLabelText(/code-editor/).dataset.modeId).toMatch('vue');
  });

  it('格式化編輯器內容', async () => {
    const flagStore = useFlagStore();

    renderComponent(Editor, { props: { model: 'VUE' } });
    renderComponent(LoadingStatus);
    flagStore.setLoading({ isOpen: true, type: 'Code formatter' });
    await nextTick();
    flagStore.setFormatter({ model: 'VUE', isFormatter: true });
    expect(await screen.findByText('Code formatter finished')).toBeInTheDocument();
  });

  it('建立新專案', async () => {
    const flagStore = useFlagStore();

    renderComponent(Editor, { props: { model: 'VUE' } });
    renderComponent(LoadingStatus);
    flagStore.setCreateProjectFlag(true);
    flagStore.setLoading({ isOpen: true, type: 'Create new project' });
    await nextTick();
    expect(await screen.findByText('Create new project finished')).toBeInTheDocument();
  });

  it('嵌入檔案', async () => {
    const flagStore = useFlagStore();

    renderComponent(Editor, { props: { model: 'VUE' } });
    flagStore.setEmbedFlag({ model: 'VUE', isEmbed: true });
    await nextTick();
    expect(flagStore.EmbedMap.VUE).toBeFalsy();
  });
});
