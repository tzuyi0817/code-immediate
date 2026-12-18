import * as monaco from 'monaco-editor/editor/editor.api';
import { javascriptDefaults, typescriptDefaults } from 'monaco-editor/languages/features/typescript/register';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { activateProjectLanguageService, setupTestEnvironmentLanguage } from '@/monaco';
import { useProjectStore } from '@/store';
import { LANGUAGE_CONFIG_DELAY, useProjectEditor } from '.';
import type { ProjectFile } from '@/types/project';

// 語言服務在測試環境本來就不啟動，這裡只觀察以什麼設定啟動、何時重建
vi.mock('@/monaco', async importOriginal => ({
  ...(await importOriginal<typeof import('@/monaco')>()),
  activateProjectLanguageService: vi.fn(() => Promise.resolve()),
}));

const FILES: ProjectFile[] = [
  { path: 'index.html', content: '<div id="app"></div>' },
  { path: 'src/main.ts', content: 'const answer = 42;' },
  { path: 'src/components/Foo.vue', content: '<template>foo</template>' },
];

function setup(files: readonly ProjectFile[] = FILES) {
  const pinia = createPinia();

  setActivePinia(pinia);

  const store = useProjectStore();

  store.setProject({ files, folders: [] });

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

/** 讓設定檔的變更觸發 watcher，再等過重建前的 debounce */
async function waitForRestart() {
  await nextTick();
  await vi.advanceTimersByTimeAsync(LANGUAGE_CONFIG_DELAY);
}

describe('useProjectEditor', async () => {
  await setupTestEnvironmentLanguage();
  // 測試環境載入的是不含語言套件的 editor.api，正式環境由完整的 monaco-editor 註冊這些語言
  monaco.languages.register({ id: 'typescript' });
  monaco.languages.register({ id: 'javascript' });

  let app: ReturnType<typeof setup>['app'] | undefined;

  function start(files?: readonly ProjectFile[]) {
    const context = setup(files);

    app = context.app;

    return context;
  }

  afterEach(() => {
    app?.unmount();
  });

  it('建立任何 model 之前，先同步關掉 Monaco 內建的 TypeScript 與 JavaScript 模式', () => {
    const setTsMode = vi.spyOn(typescriptDefaults, 'setModeConfiguration');
    const setJsMode = vi.spyOn(javascriptDefaults, 'setModeConfiguration');
    const createModel = vi.spyOn(monaco.editor, 'createModel');

    try {
      start();

      const firstModelOrder = Math.min(...createModel.mock.invocationCallOrder);

      expect(setTsMode).toHaveBeenCalledWith({});
      expect(setJsMode).toHaveBeenCalledWith({});
      expect(setTsMode.mock.invocationCallOrder[0]).toBeLessThan(firstModelOrder);
      expect(setJsMode.mock.invocationCallOrder[0]).toBeLessThan(firstModelOrder);
    } finally {
      setTsMode.mockRestore();
      setJsMode.mockRestore();
      createModel.mockRestore();
    }
  });

  it('一開始就為專案的每個檔案註冊 model，檔案之間才能互相解析', () => {
    start();

    const paths = monaco.editor.getModels().map(model => model.uri.path);

    expect(paths.toSorted((a, b) => a.localeCompare(b))).toEqual([
      '/index.html',
      '/src/components/Foo.vue',
      '/src/main.ts',
    ]);
  });

  it('為之後新增的檔案註冊 model', async () => {
    const { store } = start();

    store.createFile('src/utils/sum.ts', 'export const sum = 1;');
    await nextTick();

    const model = monaco.editor.getModel(monaco.Uri.file('/src/utils/sum.ts'));

    expect(model?.getValue()).toBe('export const sum = 1;');
    expect(model?.getLanguageId()).toBe('typescript');
  });

  it('開啟檔案前不顯示任何 model', () => {
    const { getModel } = start();

    expect(getModel()).toBeNull();
  });

  it('以 URI 與語言都依路徑決定的 model 開啟作用中的檔案', async () => {
    const { store, getModel } = start();

    store.setActivePath('src/main.ts');
    await nextTick();

    expect(getModel()?.uri.toString()).toBe('file:///src/main.ts');
    expect(getModel()?.getLanguageId()).toBe('typescript');
    expect(getModel()?.getValue()).toBe('const answer = 42;');
  });

  it('把編輯內容寫回專案', async () => {
    const { store, getModel } = start();

    store.setActivePath('src/main.ts');
    await nextTick();
    getModel()?.setValue('const answer = 43;');

    expect(store.files.find(file => file.path === 'src/main.ts')?.content).toBe('const answer = 43;');
  });

  it('在同一個編輯器切換 model，並保留每個檔案的 model', async () => {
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

  it('反映在編輯器之外變更的內容', async () => {
    const { store, getModel } = start();

    store.setActivePath('index.html');
    await nextTick();
    store.updateFileContent('index.html', '<main></main>');
    await nextTick();

    expect(getModel()?.getValue()).toBe('<main></main>');
  });

  it('檔案改名後，改用新路徑的 model', async () => {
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

  it('釋放被刪除檔案的 model 並清空編輯器', async () => {
    const { store, getModel } = start();

    store.setActivePath('src/main.ts');
    await nextTick();

    const model = getModel();

    store.deleteEntry('src/main.ts');
    await nextTick();

    expect(model?.isDisposed()).toBe(true);
    expect(getModel()).toBeNull();
  });

  it('跳轉到另一個檔案時開啟目標檔案', async () => {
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

  it('不開啟不屬於專案的檔案', async () => {
    const { store, openEditor } = start();

    store.setActivePath('index.html');
    await nextTick();

    expect(await openEditor(monaco.Uri.file('/node_modules/vue/index.d.ts'))).toBe(false);
    expect(store.activePath).toBe('index.html');
  });

  it('卸載時釋放編輯器與所有 model', async () => {
    const { store, getModel, app: mounted } = start();

    store.setActivePath('src/main.ts');
    await nextTick();

    const model = getModel();

    mounted.unmount();
    app = undefined;

    expect(model?.isDisposed()).toBe(true);
  });

  describe('專案設定改變時重建語言服務', () => {
    const TSCONFIG = { path: 'tsconfig.json', content: JSON.stringify({ compilerOptions: { strict: false } }) };
    const PACKAGE_JSON = { path: 'package.json', content: JSON.stringify({ dependencies: { vue: '^3.5.0' } }) };

    function startWithConfig() {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

      const context = start();

      context.store.setProject({ files: [...context.store.files, TSCONFIG, PACKAGE_JSON], folders: [] });
      vi.mocked(activateProjectLanguageService).mockClear();

      return context;
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it('一開始就以專案的設定啟動', () => {
      vi.mocked(activateProjectLanguageService).mockClear();
      start([...FILES, TSCONFIG, PACKAGE_JSON]);

      expect(activateProjectLanguageService).toHaveBeenCalledExactlyOnceWith({
        compilerOptions: { strict: false },
        dependencies: { vue: '^3.5.0' },
      });
    });

    it('啟動時設定檔不是合法的 JSON，先以空設定啟動，修好後以正確的設定重建', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      vi.mocked(activateProjectLanguageService).mockClear();

      const { store } = start([...FILES, { path: 'tsconfig.json', content: '{ "compilerOptions": ' }, PACKAGE_JSON]);

      expect(activateProjectLanguageService).toHaveBeenCalledExactlyOnceWith({ compilerOptions: {}, dependencies: {} });

      store.updateFileContent('tsconfig.json', TSCONFIG.content);
      await waitForRestart();

      expect(activateProjectLanguageService).toHaveBeenLastCalledWith({
        compilerOptions: { strict: false },
        dependencies: { vue: '^3.5.0' },
      });
    });

    it('tsconfig.json 的 compilerOptions 改變時，以新設定重建', async () => {
      const { store } = startWithConfig();

      await waitForRestart();
      store.updateFileContent('tsconfig.json', JSON.stringify({ compilerOptions: { strict: true } }));
      await waitForRestart();

      expect(activateProjectLanguageService).toHaveBeenLastCalledWith({
        compilerOptions: { strict: true },
        dependencies: { vue: '^3.5.0' },
      });
    });

    it('換成另一個專案（切換樣板）時，以新專案的設定重建', async () => {
      const { store } = startWithConfig();

      await waitForRestart();
      store.setProject({
        files: [
          { path: 'src/App.tsx', content: '' },
          { path: 'tsconfig.json', content: JSON.stringify({ compilerOptions: { jsx: 'react-jsx' } }) },
          { path: 'package.json', content: JSON.stringify({ dependencies: { react: '^19.2.0' } }) },
        ],
        folders: [],
      });
      await waitForRestart();

      expect(activateProjectLanguageService).toHaveBeenLastCalledWith({
        compilerOptions: { jsx: 'react-jsx' },
        dependencies: { react: '^19.2.0' },
      });
    });

    it.each([
      ['編輯一般檔案', 'src/main.ts', 'const answer = 43;'],
      ['設定檔編輯到一半、不是合法的 JSON', 'tsconfig.json', '{ "compilerOptions": '],
      ['只改了不影響型別檢查的欄位', 'package.json', JSON.stringify({ dependencies: { vue: '^3.5.0' }, scripts: {} })],
    ])('%s時不重建', async (_label, path, content) => {
      const { store } = startWithConfig();

      await waitForRestart();
      vi.mocked(activateProjectLanguageService).mockClear();
      store.updateFileContent(path, content);
      await waitForRestart();

      expect(activateProjectLanguageService).not.toHaveBeenCalled();
    });

    it('設定連續變更時，停下來之後才重建一次', async () => {
      const { store } = startWithConfig();

      await waitForRestart();
      vi.mocked(activateProjectLanguageService).mockClear();
      store.updateFileContent('tsconfig.json', JSON.stringify({ compilerOptions: { strict: true } }));
      await nextTick();
      await vi.advanceTimersByTimeAsync(LANGUAGE_CONFIG_DELAY - 1);
      store.updateFileContent('tsconfig.json', JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }));
      await waitForRestart();

      expect(activateProjectLanguageService).toHaveBeenCalledOnce();
    });

    it('重建失敗後，設定檔再有變動時，即使設定相同也會重試', async () => {
      const { store } = startWithConfig();
      const strict = { compilerOptions: { strict: true } };

      await waitForRestart();
      vi.mocked(activateProjectLanguageService).mockRejectedValueOnce(new Error('cdn down'));
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      store.updateFileContent('tsconfig.json', JSON.stringify(strict));
      await waitForRestart();
      vi.mocked(activateProjectLanguageService).mockClear();
      // 只改排版：設定與失敗的那次相同
      store.updateFileContent('tsconfig.json', JSON.stringify(strict, null, 2));
      await waitForRestart();

      expect(activateProjectLanguageService).toHaveBeenCalledExactlyOnceWith({
        ...strict,
        dependencies: { vue: '^3.5.0' },
      });
    });
  });
});
