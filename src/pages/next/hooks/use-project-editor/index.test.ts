import * as monaco from 'monaco-editor/editor/editor.api';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { setupTestEnvironmentLanguage } from '@/monaco';
import { useProjectStore } from '@/store';
import { useProjectEditor } from '.';

function setup() {
  const pinia = createPinia();

  setActivePinia(pinia);

  const store = useProjectStore();

  store.setProject({
    files: [
      { path: 'index.html', content: '<div id="app"></div>' },
      { path: 'src/main.ts', content: 'const answer = 42;' },
      { path: 'src/components/Foo.vue', content: '<template>foo</template>' },
    ],
    folders: [],
  });

  let composable: ReturnType<typeof useProjectEditor> | undefined;
  const registerEditorOpener = vi.spyOn(monaco.editor, 'registerEditorOpener');

  const host = document.createElement('div');
  const app = createApp({
    setup() {
      composable = useProjectEditor();

      return () => null;
    },
  });

  app.use(pinia).mount(document.createElement('div'));

  if (!composable) throw new Error('useProjectEditor 尚未初始化');

  composable.mount(host);

  const { getEditor } = composable;
  const getModel = () => getEditor()?.getModel() ?? null;

  /** 模擬 Monaco 在「跳到定義」落在別的檔案時，向已註冊的 opener 提出的開啟要求 */
  async function openEditor(resource: monaco.Uri, position?: monaco.IPosition) {
    const opener = registerEditorOpener.mock.lastCall?.[0];
    const source = getEditor();

    if (!opener || !source) throw new Error('editor opener 尚未註冊');

    return opener.openCodeEditor(source, resource, position);
  }

  return { store, app, getModel, getEditor, openEditor };
}

describe('useProjectEditor', async () => {
  await setupTestEnvironmentLanguage();
  // 測試環境載入的是不含語言套件的 editor.api，正式環境由完整的 monaco-editor 註冊這些語言
  monaco.languages.register({ id: 'typescript' });
  monaco.languages.register({ id: 'javascript' });

  let app: ReturnType<typeof setup>['app'] | undefined;

  function start() {
    const context = setup();

    app = context.app;

    return context;
  }

  afterEach(() => {
    app?.unmount();
  });

  it('registers a model for every project file up front, so files can resolve each other', () => {
    start();

    const paths = monaco.editor.getModels().map(model => model.uri.path);

    expect(paths.toSorted((a, b) => a.localeCompare(b))).toEqual([
      '/index.html',
      '/src/components/Foo.vue',
      '/src/main.ts',
    ]);
  });

  it('registers a model for a file added later', async () => {
    const { store } = start();

    store.createFile('src/utils/sum.ts', 'export const sum = 1;');
    await nextTick();

    const model = monaco.editor.getModel(monaco.Uri.file('/src/utils/sum.ts'));

    expect(model?.getValue()).toBe('export const sum = 1;');
    expect(model?.getLanguageId()).toBe('typescript');
  });

  it('shows no model until a file is opened', () => {
    const { getModel } = start();

    expect(getModel()).toBeNull();
  });

  it('opens the active file in a model whose URI and language follow its path', async () => {
    const { store, getModel } = start();

    store.setActivePath('src/main.ts');
    await nextTick();

    expect(getModel()?.uri.toString()).toBe('file:///src/main.ts');
    expect(getModel()?.getLanguageId()).toBe('typescript');
    expect(getModel()?.getValue()).toBe('const answer = 42;');
  });

  it('writes edits back to the project', async () => {
    const { store, getModel } = start();

    store.setActivePath('src/main.ts');
    await nextTick();
    getModel()?.setValue('const answer = 43;');

    expect(store.files.find(file => file.path === 'src/main.ts')?.content).toBe('const answer = 43;');
  });

  it('switches models on the same editor and keeps each file’s model', async () => {
    const { store, getModel } = start();

    store.setActivePath('src/main.ts');
    await nextTick();

    const mainModel = getModel();

    store.setActivePath('src/components/Foo.vue');
    await nextTick();

    expect(getModel()?.getLanguageId()).toBe('vue');
    expect(getModel()).not.toBe(mainModel);

    store.setActivePath('src/main.ts');
    await nextTick();

    expect(getModel()).toBe(mainModel);
  });

  it('picks up content changed outside the editor', async () => {
    const { store, getModel } = start();

    store.setActivePath('index.html');
    await nextTick();
    store.updateFileContent('index.html', '<main></main>');
    await nextTick();

    expect(getModel()?.getValue()).toBe('<main></main>');
  });

  it('follows a renamed file with a model at the new path', async () => {
    const { store, getModel } = start();

    store.setActivePath('src/main.ts');
    await nextTick();

    const oldModel = getModel();

    store.renameEntry('src/main.ts', 'src/entry.js');
    await nextTick();

    expect(oldModel?.isDisposed()).toBe(true);
    expect(getModel()?.uri.toString()).toBe('file:///src/entry.js');
    expect(getModel()?.getLanguageId()).toBe('javascript');
    expect(getModel()?.getValue()).toBe('const answer = 42;');
  });

  it('disposes the model of a deleted file and clears the editor', async () => {
    const { store, getModel } = start();

    store.setActivePath('src/main.ts');
    await nextTick();

    const model = getModel();

    store.deleteEntry('src/main.ts');
    await nextTick();

    expect(model?.isDisposed()).toBe(true);
    expect(getModel()).toBeNull();
  });

  it('opens the target file when a jump leads to another file', async () => {
    const { store, getModel, getEditor, openEditor } = start();
    const target = monaco.Uri.file('/src/main.ts');

    store.setActivePath('index.html');
    await nextTick();

    // 「跳到定義」落在別的檔案時，Monaco 會透過 editor opener 要求開啟它
    const opened = await openEditor(target, { lineNumber: 1, column: 7 });
    await nextTick();

    expect(opened).toBe(true);
    expect(store.activePath).toBe('src/main.ts');
    expect(getModel()?.uri.path).toBe('/src/main.ts');
    expect(getEditor()?.getPosition()).toMatchObject({ lineNumber: 1, column: 7 });
  });

  it('declines to open a file that is not part of the project', async () => {
    const { store, openEditor } = start();

    store.setActivePath('index.html');
    await nextTick();

    expect(await openEditor(monaco.Uri.file('/node_modules/vue/index.d.ts'))).toBe(false);
    expect(store.activePath).toBe('index.html');
  });

  it('disposes the editor and every model when unmounted', async () => {
    const { store, getModel, app: mounted } = start();

    store.setActivePath('src/main.ts');
    await nextTick();

    const model = getModel();

    mounted.unmount();
    app = undefined;

    expect(model?.isDisposed()).toBe(true);
  });
});
