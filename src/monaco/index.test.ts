import * as monaco from 'monaco-editor';
import { WORKER_INIT, WORKER_READY } from '@/workers/protocol';

/** 測試裡手動控制何時 resolve 的 promise */
function createDeferred<T>() {
  return Promise.withResolvers<T>();
}

type Deferred<T> = ReturnType<typeof createDeferred<T>>;

interface Diagnostic {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  message: string;
  severity: number;
}

/** 每次查套件版本依序取用一個，決定那一組語言服務何時建得完 */
const pinQueue: Deferred<Record<string, string>>[] = [];
/** 每組語言服務（依建立順序）各自送出、還沒回來的診斷請求 */
const diagnosticRequests: Deferred<Diagnostic[]>[][] = [];

vi.mock('@/constants/common', async importOriginal => ({
  ...(await importOriginal<typeof import('@/constants/common')>()),
  IS_TEST_MODE: false,
}));

vi.mock('@/utils/package-version', () => ({
  pinDependencyVersions: () => {
    const pin = pinQueue.shift();

    if (!pin) throw new Error('沒有預先排好的套件版本查詢');

    return pin.promise;
  },
}));

// 假的 vue worker：收到 WORKER_INIT 就回報 WORKER_READY
vi.mock('@/workers/vue.worker.ts?worker', () => ({
  default: class {
    private listener: ((event: { data: unknown }) => void) | null = null;

    addEventListener(_type: string, listener: (event: { data: unknown }) => void) {
      this.listener = listener;
    }

    removeEventListener() {
      this.listener = null;
    }

    postMessage(message: unknown) {
      if (message !== WORKER_INIT) return;

      queueMicrotask(() => this.listener?.({ data: WORKER_READY }));
    }
  },
}));

vi.mock('monaco-editor', async importOriginal => {
  const original = await importOriginal<typeof import('monaco-editor')>();
  const defaults = { setModeConfiguration() {} };

  return { ...original, typescript: { typescriptDefaults: defaults, javascriptDefaults: defaults } };
});

function createDiagnostic(message: string): Diagnostic {
  return { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, message, severity: 1 };
}

/** 讓 worker 握手、volar 的非同步流程跑完 */
function flush() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function readMarkers(model: monaco.editor.ITextModel) {
  return monaco.editor.getModelMarkers({ resource: model.uri }).map(marker => marker.message);
}

function createAttachedModel(path: string) {
  const model = monaco.editor.createModel('x', 'tsx', monaco.Uri.parse(`file:///${path}`));

  model.isAttachedToEditor = () => true;

  return model;
}

/** 回覆第 `generation` 組語言服務目前所有待回的診斷請求 */
function replyDiagnostics(generation: number, message: string) {
  for (const request of diagnosticRequests[generation] ?? []) {
    request.resolve([createDiagnostic(message)]);
  }
}

describe('activateProjectLanguageService', () => {
  beforeAll(async () => {
    const { setupTestEnvironmentLanguage } = await import('.');

    await setupTestEnvironmentLanguage();

    vi.spyOn(monaco.editor, 'createWebWorker').mockImplementation(() => {
      const requests: Deferred<Diagnostic[]>[] = [];

      diagnosticRequests.push(requests);

      const proxy = {
        getSemanticTokenLegend: () => Promise.resolve({ tokenTypes: [], tokenModifiers: [] }),
        getTriggerCharacters: () => Promise.resolve([]),
        getAutoFormatTriggerCharacters: () => Promise.resolve([]),
        getSignatureHelpTriggerCharacters: () => Promise.resolve([]),
        getSignatureHelpRetriggerCharacters: () => Promise.resolve([]),
        getDiagnostics: () => {
          const request = createDeferred<Diagnostic[]>();

          requests.push(request);

          return request.promise;
        },
      };

      return Object.assign(Object.create(null), {
        getProxy: () => Promise.resolve(proxy),
        withSyncedResources: () => Promise.resolve(proxy),
        dispose: vi.fn(),
      });
    });
  });

  it('過時的語言服務晚建完被釋放時，不清掉最新語言服務標出的錯誤', async () => {
    const { activateProjectLanguageService } = await import('.');
    const model = createAttachedModel('src/stale.tsx');
    const slowPin = createDeferred<Record<string, string>>();
    const fastPin = createDeferred<Record<string, string>>();

    pinQueue.push(slowPin, fastPin);

    const stale = activateProjectLanguageService({ dependencies: { vue: '^3.5.0' } });
    const latest = activateProjectLanguageService({});
    const latestGeneration = diagnosticRequests.length;

    fastPin.resolve({});
    await latest;
    await flush();
    replyDiagnostics(latestGeneration, 'latest');
    await flush();

    expect(readMarkers(model)).toEqual(['latest']);

    slowPin.resolve({});
    await stale;
    await flush();

    expect(readMarkers(model)).toEqual(['latest']);

    model.dispose();
  });

  it('語言服務釋放後才回來的診斷不寫回 model', async () => {
    const { activateProjectLanguageService } = await import('.');
    const model = createAttachedModel('src/late.tsx');
    const firstPin = createDeferred<Record<string, string>>();
    const secondPin = createDeferred<Record<string, string>>();

    pinQueue.push(firstPin);

    const firstGeneration = diagnosticRequests.length;
    const first = activateProjectLanguageService({});

    firstPin.resolve({});
    await first;
    await flush();

    expect(diagnosticRequests[firstGeneration]?.length).toBeGreaterThan(0);

    pinQueue.push(secondPin);

    const second = activateProjectLanguageService({ compilerOptions: { strict: true } });

    secondPin.resolve({});
    await second;
    await flush();
    replyDiagnostics(firstGeneration, 'stale');
    await flush();

    expect(readMarkers(model)).not.toContain('stale');

    model.dispose();
  });

  it('重建一開始就撤下目前那組標出的錯誤，新的那組卡住也不會留下', async () => {
    const { activateProjectLanguageService } = await import('.');
    const model = createAttachedModel('src/retire.tsx');
    const currentPin = createDeferred<Record<string, string>>();

    pinQueue.push(currentPin);

    const currentGeneration = diagnosticRequests.length;
    const current = activateProjectLanguageService({});

    currentPin.resolve({});
    await current;
    await flush();
    replyDiagnostics(currentGeneration, 'old config');
    await flush();

    expect(readMarkers(model)).toEqual(['old config']);

    // 新的那組查版本永遠不回來，模擬建立卡住
    pinQueue.push(createDeferred<Record<string, string>>());
    void activateProjectLanguageService({ compilerOptions: { jsx: 'preserve' } });

    expect(readMarkers(model)).toEqual([]);

    // 目前那組退場後才回來的診斷也不再寫回
    model.setValue('y');
    await new Promise(resolve => setTimeout(resolve, 300));
    replyDiagnostics(currentGeneration, 'late old config');
    await flush();

    expect(readMarkers(model)).toEqual([]);

    model.dispose();
  });
});
