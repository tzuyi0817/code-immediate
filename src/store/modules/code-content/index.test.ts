import { createPinia, setActivePinia } from 'pinia';
import { TEMPLATE_MAP } from '@/constants/template';
import { useCodeContentStore } from '.';
import type { CodeTemplate, CodeTemplateMap } from '@/types/code-content';

const LOADED: CodeTemplateMap = {
  HTML: { language: 'HTML', content: 'loaded-html' },
  CSS: { language: 'CSS', content: 'loaded-css', resources: [] },
  JS: { language: 'JavaScript', content: 'loaded-js', resources: [] },
  VUE: { language: 'Vue', content: '' },
};

/** 與 ProjectsPopup 開啟已存專案的流程相同 */
function loadProject(template: CodeTemplate) {
  setActivePinia(createPinia());

  const store = useCodeContentStore();

  store.setCodeMap(LOADED);
  store.setCodeTemplate(template);
  store.setTemplateMap();

  return store;
}

/** 與 TemplatePopup 選擇模板的流程相同 */
function selectTemplate(store: ReturnType<typeof useCodeContentStore>, name: CodeTemplate) {
  store.setCodeTemplate(name);
  store.setCodeMap(TEMPLATE_MAP[name]);
}

describe('程式碼內容 store', () => {
  it('載入專案後編輯，切到別的模板再切回時，帶回編輯後的內容', () => {
    const store = loadProject('Vue');

    store.setCodeContent({ type: 'HTML', code: 'edited-html' });
    store.setCodeContent({ type: 'JS', code: 'edited-js' });
    selectTemplate(store, 'React');
    selectTemplate(store, 'Vue');

    expect(store.codeContent.HTML.content).toBe('edited-html');
    expect(store.codeContent.JS.content).toBe('edited-js');
  });

  it('載入專案後編輯，直接點目前的模板不會退回載入時的內容', () => {
    const store = loadProject('Vue');

    store.setCodeContent({ type: 'HTML', code: 'edited-html' });
    selectTemplate(store, 'Vue');

    expect(store.codeContent.HTML.content).toBe('edited-html');
  });

  it('載入專案後改的語言與外部資源，切走再切回時一併保留', () => {
    const store = loadProject('Vue');

    store.setCodeLanguage({ type: 'HTML', language: 'Pug' });
    store.setCodeResource({ type: 'JS', resources: ['https://example.com/x.js'] });
    selectTemplate(store, 'React');
    selectTemplate(store, 'Vue');

    expect(store.codeContent.HTML.language).toBe('Pug');
    expect(store.codeContent.JS.resources).toEqual(['https://example.com/x.js']);
  });

  it('切換模板後的編輯不會寫進原本載入專案的模板', () => {
    const store = loadProject('Vue');

    selectTemplate(store, 'React');
    store.setCodeContent({ type: 'HTML', code: 'react-edit' });
    selectTemplate(store, 'Vue');

    expect(store.codeContent.HTML.content).toBe('loaded-html');
  });
});
