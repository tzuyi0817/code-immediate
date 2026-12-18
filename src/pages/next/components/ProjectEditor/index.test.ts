import { screen } from '@testing-library/vue';
import { nextTick } from 'vue';
import { setupTestEnvironmentLanguage } from '@/monaco';
import { useProjectStore } from '@/store';
import { renderComponent } from '@/test-utils/render';
import ProjectEditor from './index.vue';

function setup() {
  const store = useProjectStore();

  store.setProject({ files: [], folders: [] });
  store.setProject({ files: [{ path: 'src/App.vue', content: '<template>hi</template>' }], folders: [] });

  return { store, ...renderComponent(ProjectEditor) };
}

describe('ProjectEditor', async () => {
  await setupTestEnvironmentLanguage();

  it('沒有開啟的檔案時，提示選擇檔案', () => {
    setup();

    expect(screen.getByText('Select a file to start editing.')).toBeInTheDocument();
  });

  it('在編輯器顯示作用中的檔案，語言依副檔名決定', async () => {
    const { store } = setup();

    store.setActivePath('src/App.vue');
    await nextTick();

    expect(screen.queryByText('Select a file to start editing.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Code editor').dataset.modeId).toBe('vue');
  });
});
