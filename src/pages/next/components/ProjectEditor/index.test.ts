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

  it('asks to pick a file while nothing is open', () => {
    setup();

    expect(screen.getByText('Select a file to start editing.')).toBeInTheDocument();
  });

  it('shows the active file in the editor, in the language of its extension', async () => {
    const { store } = setup();

    store.setActivePath('src/App.vue');
    await nextTick();

    expect(screen.queryByText('Select a file to start editing.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Code editor').dataset.modeId).toBe('vue');
  });
});
