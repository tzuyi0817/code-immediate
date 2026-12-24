import { notifyWritten, setupPreviewRecoveryWithVite } from '@/test-utils/preview-recovery';
import { isObject } from '@/utils/check-type';

describe('預覽頁內的橋接腳本：檔案編譯得過、但執行不了（Vite 不知道，不會更新遮罩）時', () => {
  const { postMessage, importModule, fetchFile, script, overlay, createError, emit, fail, update, isStale } =
    setupPreviewRecoveryWithVite();

  const missingExport = (time: number, name = 'default') =>
    new SyntaxError(`The requested module '/src/Foo.tsx?t=${time}' does not provide an export named '${name}'`);
  const reportedErrors = () =>
    postMessage.mock.calls.map(([data]: unknown[]) => data).filter(data => isObject(data) && data.type === 'error');
  /** 執行到一半丟出的錯誤，呼叫位置裡有檔案自己的路徑 */
  const thrown = (path: string, message = 'boom') =>
    Object.defineProperty(new TypeError(message), 'stack', {
      value: `TypeError: ${message}\n    at http://localhost${path}?t=1:3:7`,
    });
  /** 確認失敗的檔案時，載入的結果；client 本身照常載入 */
  const failImportWith = (getReason: (url: string) => unknown) => {
    importModule.mockImplementation(url => Promise.reject(getReason(url)));
  };

  beforeEach(async () => {
    fail('/src/App.tsx');
    await vi.advanceTimersByTimeAsync(0);
    postMessage.mockClear();
  });

  it.each([
    ['缺少匯出', () => missingExport(1), 'does not provide an export named'],
    ['頂層丟錯', () => new TypeError('boom'), 'boom'],
    ['丟出的不是 Error', () => 'plain reason', 'plain reason'],
  ])('在 Console 顯示原因，並收掉已經修好的舊錯誤：%s', async (_name, getReason, message) => {
    failImportWith(getReason);
    await notifyWritten();

    expect(reportedErrors()).toEqual([expect.objectContaining({ message: expect.stringContaining(message) })]);
    expect(overlay).not.toBeInTheDocument();
    expect(isStale()).toBe(false);
  });

  it('同一個原因只顯示一次，換了原因才再顯示', async () => {
    fail('/src/Main.tsx');
    failImportWith(() => missingExport(1));
    await notifyWritten();
    postMessage.mockClear();
    failImportWith(() => missingExport(2));
    await notifyWritten();

    expect(reportedErrors()).toEqual([]);

    failImportWith(() => missingExport(3, 'Foo'));
    await notifyWritten();
    failImportWith(() => missingExport(4));
    await notifyWritten();

    expect(reportedErrors()).toHaveLength(2);
  });

  it('熱更新恢復後又犯同一個錯誤時，再顯示一次；還沒全部恢復時不重複', async () => {
    fail('/src/Main.tsx');
    failImportWith(() => missingExport(1));
    await notifyWritten();
    postMessage.mockClear();
    update({ applied: ['/src/App.tsx'], skipped: ['/src/Foo.tsx'] });
    await notifyWritten();

    expect(reportedErrors()).toEqual([]);

    update({ applied: ['/src/Main.tsx'] });
    fail('/src/App.tsx');
    postMessage.mockClear();
    await notifyWritten();

    expect(reportedErrors()).toHaveLength(1);
  });

  it.each([
    ['Error', missingExport],
    ['字串', () => 'plain reason'],
    ['物件', () => ({ code: 42 })],
  ])('熱更新失敗時 Vite 已經印過的原因不再顯示：%s', async (_name, getReason) => {
    console.error('[vite]', getReason(1));
    postMessage.mockClear();
    failImportWith(() => getReason(2));
    await notifyWritten();

    expect(reportedErrors()).toEqual([]);
  });

  it.each([
    ['Chrome', 'Failed to fetch dynamically imported module: http://localhost/src/Main.tsx'],
    ['Firefox', 'error loading dynamically imported module: http://localhost/src/Main.tsx'],
    ['Safari', 'Importing a module script failed.'],
  ])('還有檔案編譯不過時，不顯示它載入失敗的訊息，也不收掉遮罩：%s', async (_name, message) => {
    fail('/src/Main.tsx');
    postMessage.mockClear();
    failImportWith(url => (url.startsWith('/src/Main.tsx') ? new TypeError(message) : missingExport(1)));
    await notifyWritten();

    expect(reportedErrors()).toEqual([
      expect.objectContaining({ message: expect.stringContaining('does not provide an export named') }),
    ]);
    expect(overlay).toBeInTheDocument();
  });

  it('確認期間 Vite 送來別的錯誤時，留著遮罩', async () => {
    failImportWith(() => {
      emit('vite:error', { err: createError({ file: '/src/Lazy.tsx' }) });

      return missingExport(1);
    });
    await notifyWritten();
    await vi.advanceTimersByTimeAsync(0);

    expect(overlay).toBeInTheDocument();
  });

  describe('別的 .vue 剛改成 script 編譯不過（Vite 只送錯誤，不送更新）時', () => {
    const broken = () => new Response('', { status: 500 });
    const failScript = (message: string, loc?: { line: number; column: number }) => {
      emit('vite:error', { err: { message, loc } });
      document.body.append(overlay);
    };

    beforeEach(async () => {
      failImportWith(() => new TypeError('boom'));
      await notifyWritten();
    });

    it.each([
      ['語法錯誤', 'Unexpected token (1:6)\n/home/app/src/Bar.vue\n1  |  const = 1', { line: 1, column: 6 }],
      ['重複的 defineProps，沒有位置', 'duplicate defineProps() call\n\n/home/app/src/Bar.vue\n2  |  x', undefined],
    ])('留著它的遮罩，改對後才收掉：%s', async (_name, message, loc) => {
      fetchFile.mockImplementation(url =>
        Promise.resolve(url.startsWith('/@fs/home/app/src/Bar.vue?') ? broken() : script()),
      );
      failScript(message, loc);
      await notifyWritten();
      await notifyWritten();

      expect(overlay).toBeInTheDocument();

      fetchFile.mockImplementation(() => Promise.resolve(script()));
      await notifyWritten();

      expect(overlay).not.toBeInTheDocument();
    });

    it.each([
      ['不知道是哪個檔案', 'plain message', () => Promise.resolve(script())],
      ['確認時連不上', '/home/app/src/Bar.vue', () => Promise.reject(new TypeError('Failed to fetch'))],
    ])('當成仍是壞的，留著遮罩：%s', async (_name, message, respond) => {
      fetchFile.mockImplementation(url => (url.startsWith('/@fs') ? respond() : Promise.resolve(script())));
      failScript(message);
      await notifyWritten();

      expect(overlay).toBeInTheDocument();
    });

    it('之後的熱更新讓先前的錯誤不算數', async () => {
      failScript('plain message');
      update({ applied: ['/src/Main.vue'], skipped: ['/src/App.tsx'] });
      document.body.append(overlay);
      await notifyWritten();

      expect(overlay).not.toBeInTheDocument();
    });

    it('確認期間又有熱更新時，留著遮罩', async () => {
      fetchFile.mockImplementation(url => {
        if (url.startsWith('/@fs')) emit('vite:beforeUpdate', { updates: [] });

        return Promise.resolve(script());
      });
      failScript('/home/app/src/Bar.vue');
      await notifyWritten();

      expect(overlay).toBeInTheDocument();
    });
  });

  describe('失敗的檔案改對後，Vite 印出已更新時', () => {
    const fix = async () => {
      importModule.mockResolvedValue({});
      update({ applied: ['/src/App.tsx'] });
      await notifyWritten();
    };

    it.each([
      ['Error', () => thrown('/src/App.tsx')],
      ['不是 Error 的值', () => 'plain reason'],
    ])('檔案自己執行到一半丟錯，熱更新接不回去，要重新載入：%s', async (_name, getReason) => {
      failImportWith(getReason);
      await notifyWritten();
      await fix();

      expect(isStale()).toBe(true);
    });

    it('檔名含中文或空白時，也認得出是檔案自己丟錯', async () => {
      const path = '/src/我的 元件.tsx';

      console.error('[vite]', thrown(encodeURI(path)));
      fail(path);
      importModule.mockResolvedValue({});
      update({ applied: ['/src/App.tsx', path] });
      await notifyWritten();

      expect(isStale()).toBe(true);
    });

    it('Vite 印過原因時，在確認之前就改對也要重新載入', async () => {
      console.error('[vite]', thrown('/src/App.tsx'));
      fail('/src/App.tsx');
      await fix();

      expect(isStale()).toBe(true);
    });

    it.each([
      ['先更新了別的檔案', () => update({ applied: ['/src/Main.tsx'] })],
      ['檔案刪除後重建', () => fetchFile.mockResolvedValue(new Response('', { status: 404 }))],
    ])('丟錯過的檔案先被忘記，之後才改對時，也要重新載入：%s', async (_name, forget) => {
      failImportWith(() => thrown('/src/App.tsx'));
      await notifyWritten();
      forget();
      await notifyWritten();
      postMessage.mockClear();
      fetchFile.mockImplementation(() => Promise.resolve(script()));
      await fix();

      expect(isStale()).toBe(true);
    });

    it('丟錯過的檔案由別的元件引入而讓它失敗時，改對後要重新載入', async () => {
      failImportWith(() => thrown('/src/App.tsx'));
      await notifyWritten();
      update({ applied: ['/src/Main.tsx'] });
      fail('/src/Main.tsx');
      await fix();

      expect(isStale()).toBe(true);
    });

    it('Vite 印過的原因是檔案自己沒有執行過時，在確認之前就改對不必重新載入', async () => {
      console.error('[vite]', missingExport(1));
      fail('/src/App.tsx');
      await fix();

      expect(isStale()).toBe(false);
    });

    it('Vite 印出的原因只算在接著失敗的那個檔案上', async () => {
      console.error('[vite]', 'plain reason');
      fail('/src/Main.tsx');
      fail('/src/App.tsx');
      await fix();

      expect(isStale()).toBe(false);
    });

    it('Vite 印出的更新狀態不算失敗的原因', async () => {
      update({ applied: ['/src/Main.tsx'] });
      fail('/src/App.tsx');
      await fix();

      expect(isStale()).toBe(false);
    });

    it('一起確認的檔案裡，載得進來的不算丟錯', async () => {
      fail('/src/Main.tsx');
      importModule.mockImplementation(url =>
        url.startsWith('/src/Main.tsx') ? Promise.reject(missingExport(1)) : Promise.resolve({}),
      );
      await notifyWritten();
      importModule.mockResolvedValue({});
      update({ applied: ['/src/App.tsx', '/src/Main.tsx'] });
      await notifyWritten();

      expect(isStale()).toBe(false);
    });

    it.each([
      ['缺少匯出', () => missingExport(1)],
      ['引入的檔案丟錯', () => thrown('/src/config.ts')],
      ['編譯不過', () => thrown('/src/App.tsx', 'Failed to fetch dynamically imported module: /src/App.tsx')],
    ])('檔案自己沒有執行過，由熱更新接手，不必重新載入：%s', async (_name, getReason) => {
      failImportWith(getReason);
      await notifyWritten();
      await fix();

      expect(isStale()).toBe(false);
    });
  });

  it('丟錯過的檔案沒有人用時，之後更新別的檔案就不再等它', async () => {
    failImportWith(() => thrown('/src/App.tsx'));
    await notifyWritten();
    update({ applied: ['/src/Main.tsx'] });
    importModule.mockClear();
    await notifyWritten();

    expect(importModule).not.toHaveBeenCalled();
  });

  it('遮罩已關掉、別的檔案的同一個錯誤在確認結束後才送到時，不再顯示', async () => {
    const showLazyError = () => {
      emit('vite:error', { err: createError({ file: '/src/Lazy.tsx' }) });
      document.body.append(overlay);
    };

    showLazyError();
    await vi.advanceTimersByTimeAsync(0);
    overlay.remove();
    failImportWith(() => new TypeError('boom'));

    for (let count = 0; count < 2; count += 1) {
      await notifyWritten();
      showLazyError();
      await vi.advanceTimersByTimeAsync(300);

      expect(overlay).not.toBeInTheDocument();
    }
  });

  describe('遮罩已關掉、確認後等待期間又有動靜時，看過的錯誤之後不再顯示', () => {
    const showErrorIn = async (file: string) => {
      emit('vite:error', { err: createError({ file }) });
      document.body.append(overlay);
      await vi.advanceTimersByTimeAsync(0);
    };

    beforeEach(async () => {
      await showErrorIn('/src/Lazy.tsx');
      await showErrorIn('/src/Other.tsx');
      overlay.remove();
      failImportWith(() => new TypeError('boom'));
      await notifyWritten();
    });

    it('等待期間送來其中一個檔案的錯誤', async () => {
      await showErrorIn('/src/Lazy.tsx');
      await vi.advanceTimersByTimeAsync(300);
      await notifyWritten();
      await showErrorIn('/src/Other.tsx');

      expect(overlay).not.toBeInTheDocument();
    });

    it('等待期間又有熱更新', async () => {
      update({ applied: ['/src/style.css'] });
      await vi.advanceTimersByTimeAsync(300);
      await notifyWritten();
      await showErrorIn('/src/Other.tsx');

      expect(overlay).not.toBeInTheDocument();
    });
  });

  it.each([
    ['由確認收掉', () => {}],
    ['確認前就被使用者或樣式更新關掉', () => overlay.remove()],
  ])('遮罩關掉後又改回原本的錯誤時，照常顯示：%s', async (_name, closeOverlay) => {
    closeOverlay();
    failImportWith(() => missingExport(1));
    await notifyWritten();
    await vi.advanceTimersByTimeAsync(300);
    failImportWith(() => {
      emit('vite:error', { err: createError() });
      document.body.append(overlay);

      return new TypeError('Failed to fetch dynamically imported module: /src/App.tsx');
    });
    await notifyWritten();
    await vi.advanceTimersByTimeAsync(0);

    expect(overlay).toBeInTheDocument();
  });
});
