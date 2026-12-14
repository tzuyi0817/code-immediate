import * as monaco from 'monaco-editor/editor/editor.api';
import themeDark from 'shiki/themes/dark-plus.mjs';
import { onUnmounted, watch } from 'vue';
import { useProjectStore } from '@/store';
import { getLanguageFromPath } from '@/utils/project-language';

interface FileModel {
  model: monaco.editor.ITextModel;
  /** 切到別的檔案前記下的捲動位置與游標，切回來時還原 */
  viewState: monaco.editor.ICodeEditorViewState | null;
}

const EDITOR_OPTIONS: monaco.editor.IStandaloneEditorConstructionOptions = {
  model: null,
  automaticLayout: true,
  minimap: { enabled: false },
  theme: themeDark.name,
  fontSize: 13,
  fontFamily: 'MonoLisa, monospace',
  contextmenu: false,
  fixedOverflowWidgets: true,
  tabSize: 2,
  scrollBeyondLastLine: false,
};

/** model 的 URI 就是檔案在專案內的路徑，之後跨檔的型別解析與跳轉都靠它對應 */
function toUri(path: string) {
  return monaco.Uri.file(`/${path}`);
}

/**
 * 專案模式的編輯器：整個頁面只有一個 Monaco instance，切換檔案就是換 model。
 * 每個開過的檔案各有一個 model（保留各自的復原紀錄），檔案被刪除或改名時才釋放。
 */
export function useProjectEditor() {
  const projectStore = useProjectStore();
  const fileModels = new Map<string, FileModel>();
  let editor: monaco.editor.IStandaloneCodeEditor | null = null;
  /** 目前顯示在編輯器裡的檔案 */
  let shownPath: string | null = null;

  function getContent(path: string) {
    return projectStore.files.find(file => file.path === path)?.content;
  }

  function createFileModel(path: string, content: string): FileModel {
    const model = monaco.editor.createModel(content, getLanguageFromPath(path), toUri(path));

    model.onDidChangeContent(() => {
      const value = model.getValue();

      // 內容相同代表這次變更是從專案同步進來的，不必再寫回去
      if (value !== getContent(path)) {
        projectStore.updateFileContent(path, value);
      }
    });

    return { model, viewState: null };
  }

  function ensureFileModel(path: string, content: string) {
    const existing = fileModels.get(path);

    if (existing) return existing;

    const created = createFileModel(path, content);

    fileModels.set(path, created);

    return created;
  }

  /** 釋放已不存在的檔案，並把在編輯器以外發生的內容變更帶進 model */
  function syncModels() {
    for (const [path, { model }] of fileModels) {
      const content = getContent(path);

      if (content === undefined) {
        model.dispose();
        fileModels.delete(path);
      } else if (model.getValue() !== content) {
        model.setValue(content);
      }
    }
  }

  function showActiveFile() {
    if (!editor) return;

    const previous = shownPath === null ? undefined : fileModels.get(shownPath);
    const path = projectStore.activePath;
    const content = path === null ? undefined : getContent(path);

    if (previous) previous.viewState = editor.saveViewState();

    if (path === null || content === undefined) {
      shownPath = null;
      editor.setModel(null);

      return;
    }

    const next = ensureFileModel(path, content);

    shownPath = path;
    editor.setModel(next.model);

    if (next.viewState) editor.restoreViewState(next.viewState);
  }

  function mount(element: HTMLElement) {
    editor = monaco.editor.create(element, EDITOR_OPTIONS);
    showActiveFile();
  }

  function getEditor() {
    return editor;
  }

  watch(
    () => projectStore.files,
    () => {
      syncModels();
      showActiveFile();
    },
  );

  watch(() => projectStore.activePath, showActiveFile);

  onUnmounted(() => {
    editor?.dispose();
    editor = null;

    for (const { model } of fileModels.values()) {
      model.dispose();
    }

    fileModels.clear();
  });

  return { mount, getEditor };
}
