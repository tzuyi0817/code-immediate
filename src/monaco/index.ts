import * as volar from '@volar/monaco';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';
import { Registry } from 'monaco-textmate';
import { loadWASM } from 'onigasm';
import { IS_TEST_MODE } from '@/constants/common';
import { GRAMMAR_PLIST, GRAMMAR_SCOPE_NAME_MAP, type GrammarScope } from '@/constants/grammar';
import { VUE_COMPILER_TARGET } from '@/constants/template';
import { createLatestResource, type Disposable } from '@/utils/latest-resource';
import { pinDependencyVersions } from '@/utils/package-version';
import { WORKER_INIT, WORKER_READY, type CreateData } from '@/workers/protocol';
import VueWorker from '@/workers/vue.worker.ts?worker';
import type { WorkerLanguageService } from '@volar/monaco/worker';
import type { languages as MonacoLanguages } from 'monaco-editor';

interface ProjectLanguageServiceOptions {
  /** 專案 tsconfig.json 的 compilerOptions，蓋在編輯器的預設值之上 */
  compilerOptions?: Record<string, unknown>;
  /** 專案 package.json 宣告的套件版本，決定從 CDN 抓哪一版的型別 */
  dependencies?: Record<string, string>;
}

/** 由同一個語言服務處理的語言 */
const PROJECT_LANGUAGES = ['vue', 'typescript', 'javascript', 'tsx', 'jsx'];

/** `tsx` / `jsx` 是自行註冊的語言，括號配對與註解快捷鍵要另外設定 */
const SCRIPT_LANGUAGE_CONFIGURATION: MonacoLanguages.LanguageConfiguration = {
  comments: { lineComment: '//', blockComment: ['/*', '*/'] },
  brackets: [
    ['{', '}'],
    ['[', ']'],
    ['(', ')'],
  ],
  autoClosingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"', notIn: ['string'] },
    { open: "'", close: "'", notIn: ['string', 'comment'] },
    { open: '`', close: '`', notIn: ['string', 'comment'] },
  ],
};

/** 語言服務需要讀到的檔案；lockfile、圖片之類的同步過去只是白佔 worker 的記憶體 */
const PROJECT_SOURCE_PATTERN = /\.(?:vue|[cm]?[jt]sx?|json|css)$/;

/**
 * 舊 worker 在 providers 拆掉之後多留一會兒才關：volar 的自動插入在按鍵後 100ms 才送出請求，
 * 拆掉時不會取消，送到已關閉的 worker 會變成未處理的 rejection。
 */
const RETIRED_WORKER_LIFETIME = 200;

const BASE_URL = IS_TEST_MODE ? 'http://localhost:3000/' : '';

const TSCONFIG = {
  compilerOptions: {
    allowJs: true,
    checkJs: true,
    jsx: 'Preserve',
    target: 'ESNext',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    allowImportingTsExtensions: true,
  },
};

const replaceProjectLanguageService = createLatestResource(buildProjectLanguageService);

let isProjectMode = false;
/** 已建立幾組專案語言服務；每組以此編號當自己的 markers owner */
let projectServiceCount = 0;

export async function initMonacoEditor() {
  // monaco 官方以全域變數傳遞 worker factory，且其 .d.ts 已宣告 MonacoEnvironment，
  // 直接指派才能讓 getWorker 的簽章受型別檢查
  // eslint-disable-next-line unicorn/no-global-object-property-assignment
  globalThis.MonacoEnvironment = {
    getWorker(_: string, label: string) {
      if (label === 'typescript' || label === 'javascript') {
        return new TsWorker();
      }

      if (label === 'json') return new JsonWorker();

      if (label === 'css' || label === 'scss' || label === 'less') {
        return new CssWorker();
      }

      if (label === 'html') return new HtmlWorker();

      return new EditorWorker();
    },
  };
  await loadWASM(`${BASE_URL}onigasm/onigasm.wasm`);
  const { registerShikiTheme } = await import('./highlight');

  await setupCustomLanguage();
  registerShikiTheme();
}

/**
 * 啟動 vue worker 並完成握手：送出 WORKER_INIT，待 worker 回報 WORKER_READY 才 resolve。
 * 唯有等到 WORKER_READY，createData 才不會落到尚未被 worker.initialize 替換掉的處理器上。
 */
function startVueWorker() {
  const worker = new VueWorker();

  return new Promise<Worker>(resolve => {
    const onMessage = ({ data }: MessageEvent) => {
      if (data !== WORKER_READY) return;

      worker.removeEventListener('message', onMessage);
      resolve(worker);
    };

    worker.addEventListener('message', onMessage);
    worker.postMessage(WORKER_INIT);
  });
}

async function setupCustomLanguage() {
  const { languages, Uri, editor } = await import('monaco-editor');

  languages.register({ id: 'haml', extensions: ['.haml'] });
  languages.register({ id: 'sass', extensions: ['.sass'] });
  languages.register({ id: 'stylus', extensions: ['.styl'] });
  languages.register({ id: 'postcss', extensions: ['.postcss'] });
  languages.register({ id: 'livescript', extensions: ['.mlx'] });
  languages.register({ id: 'tsx', extensions: ['.tsx'] });
  languages.register({ id: 'jsx', extensions: ['.jsx'] });
  languages.setLanguageConfiguration('tsx', SCRIPT_LANGUAGE_CONFIGURATION);
  languages.setLanguageConfiguration('jsx', SCRIPT_LANGUAGE_CONFIGURATION);
  await setupVueLanguage(languages, Uri, editor);
}

export async function setupTestEnvironmentLanguage() {
  const { languages } = await import('monaco-editor');

  languages.register({ id: 'html' });
  languages.register({ id: 'markdown' });
  await setupCustomLanguage();
}

async function setupVueLanguage(
  languages: typeof import('monaco-editor').languages,
  Uri: typeof import('monaco-editor').Uri,
  editor: typeof import('monaco-editor').editor,
) {
  const { vueConfiguration } = await import('@/constants/language-configuration/vue');

  languages.register({ id: 'vue', extensions: ['.vue'] });
  languages.setLanguageConfiguration('vue', vueConfiguration);
  languages.onLanguage('vue', async () => {
    // 專案模式由 activateProjectLanguageService 統一接管，這裡不再另開一個只管 vue 的 worker
    if (IS_TEST_MODE || isProjectMode) return;

    const worker = await createVueWorker<WorkerLanguageService>({ tsconfig: createTsConfig() });
    const languageId = ['vue'];
    const getSyncUris = () => [Uri.parse('file:///demo.vue')];

    volar.activateMarkers(worker, languageId, 'vue', getSyncUris, editor);
    volar.activateAutoInsertion(worker, languageId, getSyncUris, editor);
    await volar.registerProviders(worker, languageId, getSyncUris, languages);
  });
}

function createTsConfig(compilerOptions: Record<string, unknown> = {}): CreateData['tsconfig'] {
  return {
    compilerOptions: { ...TSCONFIG.compilerOptions, ...compilerOptions },
    vueCompilerOptions: { target: VUE_COMPILER_TARGET },
  };
}

/**
 * 專案模式（/next）的語言服務：vue、ts、js 交給同一個 volar worker，
 * `.vue` 與 `.ts` 互相 import 才解析得到彼此的型別，跳轉也才能跨檔。
 *
 * - 所有 `file://` 的 model 都同步進 worker，也就是專案內的每個檔案。
 * - Monaco 內建的 TypeScript worker 只看得到單一檔案，功能全部關掉，避免兩邊各報一次。
 * - 必須在建立任何 model 之前呼叫：旗標是同步設下的，之後 vue 語言的 onLanguage 才會讓出。
 * - 可以重複呼叫：worker 建立時就固定了 tsconfig 與套件版本，專案設定改變（例如切換樣板）時，
 *   以新的設定換掉整組語言服務。目前那組的錯誤標示依的是舊設定，一開始重建就撤下；
 *   補全、hover 等留到新的那組建好才換下，建立失敗或卡住時照常可用。
 */
export async function activateProjectLanguageService(options: ProjectLanguageServiceOptions = {}) {
  if (IS_TEST_MODE) return;

  isProjectMode = true;

  await replaceProjectLanguageService(options);
}

async function buildProjectLanguageService({
  compilerOptions,
  dependencies = {},
}: ProjectLanguageServiceOptions): Promise<Disposable> {
  const { languages, editor, typescript } = await import('monaco-editor');

  // 內建的 TypeScript 模式在第一個 ts／js model 出現後才載入，而且只在載入當下讀一次設定，
  // 所以要趕在任何網路請求之前關掉；晚了它的診斷會留著，與 volar 的各報一次。
  for (const defaults of [typescript.typescriptDefaults, typescript.javascriptDefaults]) {
    defaults.setModeConfiguration({});
  }

  // 一般的 JS 專案不做型別檢查，要檢查由專案的 tsconfig.json 自己開
  const tsconfig = createTsConfig({ checkJs: false, ...compilerOptions });
  // 查版本與啟動 worker 互不相依，不讓前者擋住後者
  const createData = pinDependencyVersions(dependencies).then(pinned => ({ tsconfig, dependencies: pinned }));
  const worker = await createVueWorker<WorkerLanguageService>(createData);

  const getSyncUris = () => {
    return editor
      .getModels()
      .map(model => model.uri)
      .filter(uri => uri.scheme === 'file' && PROJECT_SOURCE_PATTERN.test(uri.path));
  };

  projectServiceCount += 1;

  // 每組用自己的 owner：過時的那組晚一步建完被釋放時，只清掉自己標的錯誤，不會連最新那組一起清空
  const markersOwner = `project-${projectServiceCount}`;
  let isRetired = false;

  // 退場後才回來的診斷（舊 worker 還留著 RETIRED_WORKER_LIFETIME）不再寫回 model
  const markersEditor: typeof editor = {
    ...editor,
    setModelMarkers(...args) {
      if (!isRetired) {
        editor.setModelMarkers(...args);
      }
    },
  };

  const markers = volar.activateMarkers(worker, PROJECT_LANGUAGES, markersOwner, getSyncUris, markersEditor);
  const disposables = [volar.activateAutoInsertion(worker, PROJECT_LANGUAGES, getSyncUris, editor)];

  // 專案設定一改，這組依舊設定標出的錯誤就不可信：拆掉 markers 會一併清空這組標出的錯誤，清完才擋掉之後的寫入
  const retire = () => {
    if (isRetired) return;

    markers.dispose();
    isRetired = true;
  };

  const dispose = () => {
    retire();

    for (const disposable of disposables) disposable.dispose();

    setTimeout(() => worker.dispose(), RETIRED_WORKER_LIFETIME);
  };

  try {
    const providers = await volar.registerProviders(worker, PROJECT_LANGUAGES, getSyncUris, languages);

    disposables.push(providers);
  } catch (error) {
    dispose();
    throw error;
  }

  return { dispose, retire };
}

async function createVueWorker<T extends object>(createData: CreateData | Promise<CreateData>) {
  // worker 握手要等 CDN 上的 TypeScript 下載完，與 monaco 的載入、createData 的準備互不相依，故並行
  const [worker, { editor }, data] = await Promise.all([startVueWorker(), import('monaco-editor'), createData]);

  worker.postMessage(data satisfies CreateData);

  return editor.createWebWorker<T>({ worker });
}

let grammarRegistry: Registry | undefined;

/** 共用單一 registry，讓已解析過的 grammar 在切換語言時能重用，不必重新抓取與解析 */
export function registry() {
  grammarRegistry ??= new Registry({
    getGrammarDefinition: async scopeName => {
      const source = GRAMMAR_SCOPE_NAME_MAP[scopeName as GrammarScope];

      return {
        format: GRAMMAR_PLIST.includes(scopeName) ? 'plist' : 'json',
        content: await (await fetch(`${BASE_URL}grammars/${source}`)).text(),
      };
    },
  });

  return grammarRegistry;
}
