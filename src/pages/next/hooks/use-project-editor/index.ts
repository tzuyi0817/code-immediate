import * as monaco from 'monaco-editor/editor/editor.api';
import themeDark from 'shiki/themes/dark-plus.mjs';
import { onUnmounted, watch } from 'vue';
import { activateProjectLanguageService } from '@/monaco';
import { useProjectStore } from '@/store';
import { readCompilerOptions, readDependencyVersions } from '@/utils/project-config';
import { getLanguageFromPath } from '@/utils/project-language';

interface FileModel {
  model: monaco.editor.ITextModel;
  /** 切到別的檔案前記下的捲動位置與游標，切回來時還原 */
  viewState: monaco.editor.ICodeEditorViewState | null;
  /** 上次與專案對齊時的內容；專案那邊沒變就不必再把 model 的全文取出來比對 */
  syncedContent: string;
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

/** `toUri` 的反向；不是 `file://` 的資源（例如 CDN 上的型別檔）不在專案內，回傳 undefined */
function toPath(uri: monaco.Uri) {
  return uri.scheme === 'file' ? uri.path.slice(1) : undefined;
}

/**
 * 專案模式的編輯器：整個頁面只有一個 Monaco instance，切換檔案就是換 model。
 * 專案裡每個檔案各有一個 model（保留各自的復原紀錄），不論有沒有開過：
 * 語言服務只看得到 model，全部註冊了 import 才解析得到別的檔案、跳轉才有目的地。
 * 檔案被刪除或改名時才釋放。
 */
export function useProjectEditor() {
  const projectStore = useProjectStore();
  const fileModels = new Map<string, FileModel>();
  let editor: monaco.editor.IStandaloneCodeEditor | null = null;
  /** 目前顯示在編輯器裡的檔案 */
  let shownPath: string | null = null;
  let isLanguageServiceStarted = false;

  function getContent(path: string) {
    return projectStore.files.find(file => file.path === path)?.content;
  }

  function createFileModel(path: string, content: string): FileModel {
    const model = monaco.editor.createModel(content, getLanguageFromPath(path), toUri(path));
    const fileModel: FileModel = { model, viewState: null, syncedContent: content };

    model.onDidChangeContent(() => {
      const value = model.getValue();

      fileModel.syncedContent = value;

      // 內容相同代表這次變更是從專案同步進來的，不必再寫回去
      if (value !== getContent(path)) {
        projectStore.updateFileContent(path, value);
      }
    });

    return fileModel;
  }

  function ensureFileModel(path: string, content: string) {
    const existing = fileModels.get(path);

    if (existing) return existing;

    const created = createFileModel(path, content);

    fileModels.set(path, created);

    return created;
  }

  /**
   * 啟動語言服務，整個編輯器只做一次。兩個時間點都有講究：
   * - 要等專案載入：型別檢查的設定與套件版本讀自專案的 tsconfig.json 與 package.json。
   * - 要早於第一個 model：原因見 activateProjectLanguageService。
   *
   * 啟動失敗只少了型別提示與跳轉，編輯與預覽不受影響，所以不中斷頁面，只留下警告。
   */
  function startLanguageService() {
    if (isLanguageServiceStarted || projectStore.files.length === 0) return;

    isLanguageServiceStarted = true;
    activateProjectLanguageService({
      compilerOptions: readCompilerOptions(projectStore.files),
      dependencies: readDependencyVersions(projectStore.files),
    }).catch((error: unknown) => {
      console.warn('Failed to start the project language service.', error);
    });
  }

  /** 讓 model 與專案一致：補上新檔案、釋放已不存在的，並把在編輯器以外發生的內容變更帶進 model */
  function syncModels() {
    startLanguageService();

    const paths = new Set<string>();

    for (const { path, content } of projectStore.files) {
      const fileModel = ensureFileModel(path, content);

      paths.add(path);

      // 每次按鍵都會走到這裡，沒變的檔案不取 model 全文
      if (fileModel.syncedContent === content) continue;

      fileModel.syncedContent = content;
      fileModel.model.setValue(content);
    }

    for (const [path, { model }] of fileModels) {
      if (paths.has(path)) continue;

      model.dispose();
      fileModels.delete(path);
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

  /**
   * 「跳到定義」之類的操作落在別的檔案時，Monaco 只會問有沒有人能開；
   * 這裡把它接到分頁：開啟該檔案並把游標帶到目標位置。
   * 專案以外的目標（例如 CDN 上的型別檔）沒有分頁可開，回傳 false 交還給 Monaco。
   */
  function openFileAt(resource: monaco.Uri, target?: monaco.IRange | monaco.IPosition) {
    const path = toPath(resource);

    if (path === undefined || getContent(path) === undefined) return false;

    projectStore.setActivePath(path);
    showActiveFile();

    if (!editor || !target) return true;

    const position = monaco.Position.isIPosition(target)
      ? target
      : { lineNumber: target.startLineNumber, column: target.startColumn };

    editor.setPosition(position);
    editor.revealPositionInCenterIfOutsideViewport(position);
    editor.focus();

    return true;
  }

  function mount(element: HTMLElement) {
    editor = monaco.editor.create(element, EDITOR_OPTIONS);
    showActiveFile();
  }

  function getEditor() {
    return editor;
  }

  syncModels();

  watch(
    () => projectStore.files,
    () => {
      syncModels();
      showActiveFile();
    },
  );

  watch(() => projectStore.activePath, showActiveFile);

  const editorOpener = monaco.editor.registerEditorOpener({
    openCodeEditor: (_source, resource, target) => openFileAt(resource, target),
  });

  onUnmounted(() => {
    editorOpener.dispose();
    editor?.dispose();
    editor = null;

    for (const { model } of fileModels.values()) {
      model.dispose();
    }

    fileModels.clear();
  });

  return { mount, getEditor };
}
