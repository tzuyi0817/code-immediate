/* eslint-disable no-console -- 測試的對象就是被接管的 console */
import { PARENT_ORIGIN, receiveFromHost, setupPreviewBridge, withPageGlobal } from '@/test-utils/preview-bridge';
import { isObject } from '@/utils/check-type';
import {
  createPreviewBridgeScript,
  createPreviewBridgeWritten,
  isPreviewCrashReport,
  isPreviewLoadReport,
  isPreviewStaleReport,
  PREVIEW_BRIDGE_SOURCE,
} from '..';
import clientScript from './index.js?raw';

/** 主站通知檔案已寫入，並等預覽頁確認完 */
async function notifyWritten() {
  receiveFromHost(createPreviewBridgeWritten());
  await vi.advanceTimersByTimeAsync(0);
}

describe('預覽頁內的橋接腳本：回報載入與出錯', () => {
  const { inject, postMessage } = setupPreviewBridge();

  it('啟動時先回報新的頁面載入了，之後的出錯才算在這個頁面上', () => {
    inject({ keepLoadReport: true });
    dispatchEvent(new ErrorEvent('error', { message: 'Uncaught Error: boom' }));

    const reports = postMessage.mock.calls.map(([data]: unknown[]) => data);

    expect(postMessage.mock.calls[0]?.[1]).toBe(PARENT_ORIGIN);
    expect(reports.findIndex(isPreviewLoadReport)).toBe(0);
    expect(reports.filter(isPreviewLoadReport)).toHaveLength(1);
    expect(reports.findIndex(isPreviewCrashReport)).toBeGreaterThan(0);
  });

  it('未捕捉的錯誤以 error 傳給主站', () => {
    inject();
    dispatchEvent(new ErrorEvent('error', { message: 'Uncaught Error: boom' }));

    expect(postMessage).toHaveBeenCalledWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: 'Uncaught Error: boom' },
      PARENT_ORIGIN,
    );
  });

  it.each(['ResizeObserver loop completed with undelivered notifications.', 'ResizeObserver loop limit exceeded'])(
    '瀏覽器的通知「%s」不算頁面出過錯，但照樣傳給主站顯示',
    message => {
      inject();
      dispatchEvent(new ErrorEvent('error', { message }));

      expect(postMessage).toHaveBeenCalledExactlyOnceWith(
        { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message },
        PARENT_ORIGIN,
      );
    },
  );

  it.each([
    ['訊息開頭是 Uncaught', { message: 'Uncaught Error: ResizeObserver loop limit exceeded' }],
    ['訊息沒有前綴，但帶著丟出的值', { message: 'ResizeObserver loop', error: 'ResizeObserver loop' }],
  ])('使用者自己丟出的錯誤提到 ResizeObserver loop 時，仍算頁面出過錯：%s', (_name, init) => {
    inject();
    dispatchEvent(new ErrorEvent('error', init));

    expect(postMessage.mock.calls.some(([data]: unknown[]) => isPreviewCrashReport(data))).toBe(true);
  });

  it('error 事件的 message 不是字串時，橋接不會自己丟錯，照常回報出過錯', () => {
    const onError = vi.fn();

    inject();
    addEventListener('error', onError);
    dispatchEvent(Object.assign(new Event('error'), { message: { a: 1 } }));

    // 監聽器丟錯會再觸發一次 error 事件
    expect(onError).toHaveBeenCalledOnce();
    expect(postMessage.mock.calls.filter(([data]: unknown[]) => isPreviewCrashReport(data))).toHaveLength(1);
  });

  it.each([
    ['預覽頁自己的模組（例如 .vue 編譯錯誤）', '<script type="module" src="/src/main.js"></script>', true],
    ['inline 模組', '<script type="module"></script>', true],
    ['外部網站的模組', '<script type="module" src="https://cdn.test/lib.js"></script>', false],
    ['不是模組的腳本', '<script src="/legacy.js"></script>', false],
    ['圖片', '<img src="/logo.png" alt="">', false],
  ])('載入失敗時，只有預覽頁自己的模組算頁面出過錯：%s', (_name, html, expected) => {
    const element = document.createRange().createContextualFragment(html).firstElementChild;

    if (!element) throw new Error('沒有建立元素');

    // jsdom 不會真的載入，直接派送瀏覽器在載入失敗時發出的事件：不冒泡，只有捕獲階段收得到
    document.head.append(element);
    onTestFinished(() => element.remove());
    inject();
    element.dispatchEvent(new Event('error'));

    expect(postMessage.mock.calls.some(([data]: unknown[]) => isPreviewCrashReport(data))).toBe(expected);
  });

  describe('熱更新失敗後，主站通知檔案已寫入', () => {
    const importModule = vi.fn<(url: string) => Promise<unknown>>();
    const fetchFile = vi.fn<(url: string) => Promise<Response>>();
    const script = () => new Response('', { headers: { 'content-type': 'text/javascript' } });
    const overlay = document.createElement('vite-error-overlay');
    const overlayContent = overlay.attachShadow({ mode: 'open' });
    // Vite 的遮罩自己提供 close，會一併移除鍵盤的監聽
    Object.assign(overlay, { close: () => overlay.remove() });
    /**
     * Vite 送來的錯誤；預設是第一次失敗時的錯誤。
     * React 的語法錯誤沒有 loc（line 是 null），第一行都一樣，原因與位置寫在後面幾行
     */
    const createError = ({
      file = '/src/Foo.vue',
      line = 1,
      message = 'Invalid end tag.',
    }: { file?: string; line?: number | null; message?: string } = {}) => ({
      message: `${message}\n1  |  const a = ;\n   |            ^`,
      id: `${file}?import&t=1`,
      loc: line === null ? undefined : { file: `${file}?import&t=1`, line, column: 14 },
    });
    /** 錯誤遮罩的內容，結構與 Vite 的遮罩相同：訊息不含程式碼片段，檔案路徑不含查詢字串，後面接著位置 */
    const describeError = ({ message, id, loc }: ReturnType<typeof createError>) => {
      const file = id.split('?', 1)[0] + (loc ? `:${loc.line}:${loc.column}` : '');
      const text = message.split('\n1  |', 1)[0];

      overlayContent.innerHTML = `<span class="message-body">${text}</span><pre class="file">${file}</pre>`;
    };
    /** 與 Vite client 印出的參數相同 */
    const fail = (path: string) => {
      console.error(
        '[vite]',
        `Failed to reload ${path}. This could be due to syntax errors or importing non-existent modules. (see errors above)`,
      );
    };
    const isStale = () => postMessage.mock.calls.some(([data]: unknown[]) => isPreviewStaleReport(data));

    beforeEach(() => {
      // 要在注入前啟用：腳本一開始就存下原生的 setTimeout
      vi.useFakeTimers();
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(console, 'debug').mockImplementation(() => {});
      importModule.mockReset().mockResolvedValue({});
      fetchFile.mockReset().mockImplementation(() => Promise.resolve(script()));
      vi.stubGlobal('parent', { postMessage });
      vi.stubGlobal('fetch', fetchFile);
      describeError(createError());
      document.body.append(overlay);
      // 測試環境不能在 new Function 裡動態 import，換成替身
      // eslint-disable-next-line sonarjs/code-eval -- 要執行的就是產生出來的腳本文字本身
      new Function(
        'importModule',
        createPreviewBridgeScript(PARENT_ORIGIN).replaceAll(/\bimport\((?=url|client)/g, 'importModule('),
      )(importModule);
    });

    afterEach(() => {
      vi.useRealTimers();
      overlay.remove();
    });

    it('錯誤遮罩還在、失敗的檔案已經載得進來時，回報需要重新載入', async () => {
      fail('/src/App.vue');
      await notifyWritten();

      expect(importModule).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/src\/App\.vue\?import&t=\d+$/));
      expect(isStale()).toBe(true);
    });

    it('頁面的程式覆寫 fetch 時，仍以原生的 fetch 確認', async () => {
      const pageFetch = vi.fn(() => Promise.reject(new Error('unexpected request')));

      vi.stubGlobal('fetch', pageFetch);
      fail('/src/App.vue');
      await notifyWritten();

      expect(pageFetch).not.toHaveBeenCalled();
      expect(isStale()).toBe(true);
    });

    it('路徑原本就有查詢字串時保留它', async () => {
      fail('/src/App.vue?vue&type=style&index=0&lang.css');
      await notifyWritten();

      expect(importModule).toHaveBeenCalledWith(expect.stringMatching(/&vue&type=style&index=0&lang\.css$/));
    });

    it.each([
      ['檔案本身是壞的', () => fetchFile.mockResolvedValueOnce(new Response('', { status: 500 }))],
      ['它引入的檔案是壞的', () => importModule.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
    ])('有檔案仍是壞的時不回報，下一次寫入再確認：%s', async (_name, breakOnce) => {
      fail('/src/App.vue');
      fail('/src/Other.vue');
      breakOnce();
      await notifyWritten();

      expect(isStale()).toBe(false);

      await notifyWritten();

      expect(isStale()).toBe(true);
    });

    it('監聽不到 Vite 的事件時，顯示執行不了的原因但留著遮罩，改對後才能恢復', async () => {
      fail('/src/App.tsx');
      importModule.mockRejectedValueOnce(new Error('boom'));
      postMessage.mockClear();
      await notifyWritten();

      expect(postMessage).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ type: 'error', message: expect.stringContaining('boom') }),
        PARENT_ORIGIN,
      );
      expect(overlay).toBeInTheDocument();

      await notifyWritten();

      expect(isStale()).toBe(true);
    });

    describe('頁面上有 Vite client 時', () => {
      const client = document.createElement('script');
      const on = vi.fn<(event: string, listener: (payload: unknown) => void) => void>();
      const emit = (name: string, payload: unknown) => {
        for (const [event, listener] of on.mock.calls) {
          if (event === name) listener(payload);
        }
      };
      /**
       * Vite 收到一次熱更新：發出事件，逐一套用，再發出事件；頁面沒載入過的檔案（skipped）會略過，什麼都不印。
       * 套用後才發現自己接不下來的檔案（invalidated）會請 Vite 再送一次更新給引入它的檔案，那一次帶有 firstInvalidatedBy
       */
      const update = (
        { failed = [], applied = [], skipped = [], invalidated = [] }: Partial<Record<string, string[]>>,
        firstInvalidatedBy?: string,
      ) => {
        const payload = {
          updates: [
            ...[...new Set([...failed, ...applied, ...skipped])].map(path => ({
              type: 'js-update',
              // 由引入它的檔案接手時，印出的是「更新的檔案 via 接手的檔案」
              path: path.split(' via ').at(-1),
              acceptedPath: path.split(' via ', 1)[0],
              firstInvalidatedBy,
            })),
            // 以 <link> 引入的樣式：Vite 另外印一種訊息，不算被略過
            { type: 'css-update', path: '/public/link.css', acceptedPath: '/public/link.css' },
          ],
        };

        emit('vite:beforeUpdate', payload);
        // Vite 收到任何更新都會先清掉錯誤遮罩
        overlay.remove();
        for (const path of failed) fail(path);
        for (const path of invalidated) emit('vite:invalidate', { path });
        for (const path of [...failed, ...applied]) console.debug('[vite]', `hot updated: ${path}`);
        emit('vite:afterUpdate', payload);
      };

      beforeEach(() => {
        client.type = 'module';
        client.src = '/@vite/client';
        document.head.append(client);
        on.mockReset();
        importModule.mockImplementation(url =>
          Promise.resolve(url === client.src ? { createHotContext: () => ({ on }) } : {}),
        );
      });

      afterEach(() => client.remove());

      it('使用者關掉錯誤遮罩後，失敗的檔案載得進來時仍回報需要重新載入', async () => {
        fail('/src/App.vue');
        overlay.remove();
        await notifyWritten();

        expect(isStale()).toBe(true);
      });

      it('之後的熱更新沒有再失敗時，不去載入失敗過的檔案；再失敗的照樣確認，而且只監聽一次', async () => {
        fail('/src/Foo.vue');
        await vi.advanceTimersByTimeAsync(0);
        update({ applied: ['/src/style.css', '/src/theme.module.css via /src/main.ts', '/src/Main.vue'] });
        await notifyWritten();

        expect(fetchFile).not.toHaveBeenCalled();

        fail('/src/App.vue');
        await notifyWritten();

        expect(fetchFile).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/src\/App\.vue/));
        expect(on.mock.calls.map(([event]) => event)).toEqual([
          'vite:beforeUpdate',
          'vite:invalidate',
          'vite:afterUpdate',
          'vite:error',
        ]);
        expect(isStale()).toBe(true);
      });

      it.each([
        ['只有樣式（例如 Tailwind 掃描到檔案變了）', { applied: ['/src/style.css'] }],
        ['只有路徑帶查詢字串的樣式', { applied: ['/src/theme.css?v=1'] }],
        ['只有由引入它的檔案接手的 CSS module', { applied: ['/src/theme.module.css via /src/main.ts'] }],
        ['只有元件的樣式', { applied: ['/src/Main.vue?vue&type=style&index=0&lang.scss'] }],
        ['頁面沒載入過的檔案', { skipped: ['/src/Foo.vue'] }],
        ['正常的元件與沒載入過的檔案引入同一個檔案', { applied: ['/src/Main.vue'], skipped: ['/src/Foo.vue'] }],
      ])('熱更新沒有重試失敗的檔案時，仍確認它：%s', async (_name, updated) => {
        fail('/src/App.vue');
        await vi.advanceTimersByTimeAsync(0);
        update(updated);
        await notifyWritten();

        expect(isStale()).toBe(true);
      });

      it('是否有檔案被略過只看這一次熱更新，不受前一次影響', async () => {
        fail('/src/Foo.vue');
        await vi.advanceTimersByTimeAsync(0);
        update({ failed: ['/src/App.vue'], applied: ['/src/Main.vue'] });
        update({ skipped: ['/src/Foo.vue'] });
        await notifyWritten();

        expect(fetchFile).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/src\/App\.vue/));
        expect(isStale()).toBe(true);
      });

      describe('React 的元件檔接不下更新，Vite 再送一次給引入它的檔案時，兩次一起判斷', () => {
        const shared = '/src/shared.tsx';
        const panel = '/src/Panel.tsx';

        it.each([
          [
            '後續的更新才有檔案被略過',
            { applied: [shared] },
            { applied: ['/src/Good.tsx'], skipped: ['/src/Foo.tsx'] },
          ],
          [
            '先前的更新就有檔案被略過',
            { applied: [shared], skipped: ['/src/Bar.tsx'] },
            { applied: ['/src/Layout.tsx'] },
          ],
        ])('有檔案被略過，仍確認失敗的檔案：%s', async (_name, first, followUp) => {
          fail('/src/App.tsx');
          await vi.advanceTimersByTimeAsync(0);
          update({ ...first, invalidated: [shared] });
          update(followUp, shared);
          await notifyWritten();

          expect(isStale()).toBe(true);
        });

        it('有多個檔案接不下時，等每一個的後續更新都處理完', async () => {
          fail('/src/App.tsx');
          await vi.advanceTimersByTimeAsync(0);
          update({ applied: [shared, panel], invalidated: [shared, panel] });
          update({ applied: ['/src/Layout.tsx'] }, panel);
          update({ applied: ['/src/Good.tsx'], skipped: ['/src/Foo.tsx'] }, shared);
          await notifyWritten();

          expect(isStale()).toBe(true);
        });

        it('沒有檔案被略過時，照樣忘記更早的失敗', async () => {
          fail('/src/Foo.tsx');
          await vi.advanceTimersByTimeAsync(0);
          update({ applied: [shared], invalidated: [shared] });
          update({ applied: ['/src/Good.tsx'] }, shared);
          await notifyWritten();

          expect(fetchFile).not.toHaveBeenCalled();
          expect(isStale()).toBe(false);
        });

        it('後續的更新還沒來時，更新成功的檔案先忘記自己的失敗', async () => {
          fail(shared);
          await vi.advanceTimersByTimeAsync(0);
          update({ applied: [shared], invalidated: [shared] });
          await notifyWritten();

          expect(fetchFile).not.toHaveBeenCalled();
          expect(isStale()).toBe(false);
        });

        it('沒有收到先前的更新時，後續的更新自己算一次', async () => {
          fail('/src/Foo.tsx');
          await vi.advanceTimersByTimeAsync(0);
          update({ applied: ['/src/Good.tsx'] }, shared);
          await notifyWritten();

          expect(fetchFile).not.toHaveBeenCalled();
          expect(isStale()).toBe(false);
        });

        it('後續的更新沒有來時，下一次熱更新重新判斷', async () => {
          fail('/src/Foo.tsx');
          await vi.advanceTimersByTimeAsync(0);
          update({ applied: [shared], skipped: ['/src/Bar.tsx'], invalidated: [shared] });
          update({ applied: ['/src/Main.tsx'] });
          await notifyWritten();

          expect(fetchFile).not.toHaveBeenCalled();
          expect(isStale()).toBe(false);
        });
      });

      describe('確認失敗的檔案時，仍壞著的檔案讓 Vite 又顯示錯誤遮罩', () => {
        /** Vite 收到錯誤：先發出事件，再換上新的遮罩；沒指定內容時，和使用者先前看過的是同一個錯誤 */
        const showError = (content?: Parameters<typeof createError>[0]) => {
          const err = createError(content);

          emit('vite:error', { err });
          overlay.remove();
          describeError(err);
          document.body.append(overlay);
        };

        beforeEach(async () => {
          fail('/src/App.vue');
          await vi.advanceTimersByTimeAsync(0);
          importModule.mockImplementation(() => {
            showError();

            return Promise.reject(new TypeError('Failed to fetch'));
          });
        });

        it('原本沒有遮罩（例如使用者關掉了）時，收掉它', async () => {
          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(importModule).toHaveBeenCalled();
          expect(overlay).not.toBeInTheDocument();
        });

        it.each([
          ['同一個檔案換了一種錯誤', { message: 'Unexpected token' }],
          ['同一種錯誤換了位置', { line: 2 }],
          ['壞的是另一個檔案', { file: '/src/Bar.vue' }],
        ])('使用者關掉遮罩後，沒看過的錯誤照常顯示，再關掉它才收掉：%s', async (_name, content) => {
          const showNewError = () => {
            showError(content);

            return Promise.reject(new TypeError('Failed to fetch'));
          };

          importModule.mockImplementation(showNewError);
          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).toBeInTheDocument();

          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).not.toBeInTheDocument();
        });

        it('沒有位置的錯誤（React 的語法錯誤）只有後面幾行不同時，也當成沒看過的錯誤', async () => {
          const failWith = (reason: string) => () => {
            showError({ line: null, message: `Transform failed with 1 error:\n${reason}` });

            return Promise.reject(new TypeError('Failed to fetch'));
          };

          importModule.mockImplementation(failWith('Unexpected token'));
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);
          overlay.remove();
          importModule.mockImplementation(failWith('Expected `}` but found `EOF`'));
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).toBeInTheDocument();

          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).not.toBeInTheDocument();
        });

        it('改成另一個錯誤後又改回原本的錯誤時，照常顯示', async () => {
          for (const content of [{ line: 2, message: 'Unexpected token' }, {}]) {
            importModule.mockImplementation(() => {
              showError(content);

              return Promise.reject(new TypeError('Failed to fetch'));
            });
            overlay.remove();
            await notifyWritten();
            await vi.advanceTimersByTimeAsync(0);

            expect(overlay).toBeInTheDocument();
          }
        });

        it('熱更新時換成另一個錯誤，之後又改回原本的錯誤時，照常顯示', async () => {
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);
          overlay.remove();
          emit('vite:beforeUpdate', { updates: [] });
          showError({ line: 2, message: 'Unexpected token' });
          emit('vite:afterUpdate', { updates: [] });
          await vi.advanceTimersByTimeAsync(0);
          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).toBeInTheDocument();
        });

        it.each([
          ['先到', [{ message: 'Unexpected token' }, { file: '/src/Bar.vue' }]],
          ['後到', [{ file: '/src/Bar.vue' }, { message: 'Unexpected token' }]],
        ])('兩個檔案都壞、其中一個換了錯誤時，照常顯示；再關掉後才收掉：新的錯誤%s', async (_name, contents) => {
          // 先讓使用者看過 Bar.vue 的錯誤
          showError({ file: '/src/Bar.vue' });
          await vi.advanceTimersByTimeAsync(0);
          importModule.mockImplementation(async () => {
            for (const content of contents) {
              showError(content);
              await vi.advanceTimersByTimeAsync(0);
            }

            throw new TypeError('Failed to fetch');
          });
          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(20);

          expect(overlay).toBeInTheDocument();

          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(20);

          expect(overlay).not.toBeInTheDocument();
        });

        it('同一個檔案有兩個錯誤時，關掉遮罩後都不會再出現', async () => {
          importModule.mockImplementation(async () => {
            showError();
            await vi.advanceTimersByTimeAsync(0);
            showError({ line: 5 });

            throw new TypeError('Failed to fetch');
          });
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(20);

          for (let count = 0; count < 2; count += 1) {
            overlay.remove();
            await notifyWritten();
            await vi.advanceTimersByTimeAsync(20);

            expect(overlay).not.toBeInTheDocument();
          }
        });

        it('沒有要確認的檔案時，看過的錯誤也照常顯示', async () => {
          update({ applied: ['/src/App.vue'] });
          await notifyWritten();
          showError();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).toBeInTheDocument();
        });

        it('錯誤比檔案的回應晚一點到時，一樣收掉', async () => {
          importModule.mockRejectedValue(new TypeError('Failed to fetch'));
          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(50);
          showError();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).not.toBeInTheDocument();
        });

        it('檔案一直載入不完時，不會一直收掉之後的錯誤', async () => {
          importModule.mockReturnValue(new Promise(() => {}));
          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(1300);
          showError();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).toBeInTheDocument();
        });

        it.each([
          ['清掉它的更新只有樣式（例如 Tailwind 掃描到檔案變了）', { applied: ['/src/style.css'] }],
          ['清掉它的更新全部被略過', { skipped: ['/src/Foo.vue'] }],
        ])('遮罩是 Vite 自己清掉的，檔案仍是壞的時照常顯示：%s', async (_name, updated) => {
          update(updated);
          // 接著又存了一次，這時遮罩已經不在
          update(updated);
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(importModule).toHaveBeenCalled();
          expect(overlay).toBeInTheDocument();
        });

        it('使用者關掉遮罩後，只有樣式的更新不會讓它再出現', async () => {
          overlay.remove();
          update({ applied: ['/src/style.css'] });
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(importModule).toHaveBeenCalled();
          expect(overlay).not.toBeInTheDocument();
        });

        it('Vite 清掉的遮罩照常顯示後，使用者再關掉它，下一次確認就收掉', async () => {
          update({ applied: ['/src/style.css'] });
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).toBeInTheDocument();

          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).not.toBeInTheDocument();
        });

        it('前一次確認結束時，不影響剛開始的確認', async () => {
          importModule.mockRejectedValue(new TypeError('Failed to fetch'));
          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(150);
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(100);
          showError();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).not.toBeInTheDocument();
        });

        it('樣式的更新清掉遮罩後，又有元件更新成功時，收掉它', async () => {
          update({ applied: ['/src/style.css'] });
          update({ applied: ['/src/Main.vue'], skipped: ['/src/Foo.vue'] });
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(importModule).toHaveBeenCalled();
          expect(overlay).not.toBeInTheDocument();
        });

        it('確認後又有新的熱更新時，新的錯誤照常顯示', async () => {
          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);
          update({ applied: ['/src/style.css'] });
          showError();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).toBeInTheDocument();
        });

        it('熱更新還沒處理完時，不收掉它的錯誤', async () => {
          emit('vite:beforeUpdate', { updates: [] });
          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(importModule).toHaveBeenCalled();
          expect(overlay).toBeInTheDocument();
        });

        it('原本就有遮罩時留著', async () => {
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(0);

          expect(importModule).toHaveBeenCalled();
          expect(overlay).toBeInTheDocument();
        });

        it('確認結束後才發生的錯誤，照常顯示遮罩', async () => {
          overlay.remove();
          await notifyWritten();
          await vi.advanceTimersByTimeAsync(250);
          showError();
          await vi.advanceTimersByTimeAsync(0);

          expect(overlay).toBeInTheDocument();
        });
      });

      describe('檔案編譯得過、但執行不了（Vite 不知道，不會更新遮罩）時', () => {
        const missingExport = (time: number, name = 'default') =>
          new SyntaxError(`The requested module '/src/Foo.tsx?t=${time}' does not provide an export named '${name}'`);
        const reportedErrors = () =>
          postMessage.mock.calls
            .map(([data]: unknown[]) => data)
            .filter(data => isObject(data) && data.type === 'error');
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
            [
              '重複的 defineProps，沒有位置',
              'duplicate defineProps() call\n\n/home/app/src/Bar.vue\n2  |  x',
              undefined,
            ],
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

      it('失敗時沒有遮罩（例如匯出的名稱不符），確認時才出現的錯誤照常顯示', async () => {
        overlay.remove();
        fail('/src/App.tsx');
        await vi.advanceTimersByTimeAsync(0);
        importModule.mockImplementation(() => {
          emit('vite:error', { err: createError() });
          document.body.append(overlay);

          return Promise.reject(new TypeError('Failed to fetch'));
        });
        await notifyWritten();
        await vi.advanceTimersByTimeAsync(0);

        expect(overlay).toBeInTheDocument();
      });

      it('被略過的只有樣式（例如還沒進入的頁面的樣式）時，照樣忘記更早的失敗', async () => {
        fail('/src/Foo.vue');
        await vi.advanceTimersByTimeAsync(0);
        update({ applied: ['/src/Main.vue'], skipped: ['/src/about.css'] });
        await notifyWritten();

        expect(fetchFile).not.toHaveBeenCalled();
        expect(isStale()).toBe(false);
      });

      it('樣式檔自己寫壞再改對時，熱更新已經套用，不回報需要重新載入', async () => {
        const style = '/src/Main.vue?vue&type=style&index=0&lang.css';

        fail(style);
        await vi.advanceTimersByTimeAsync(0);
        update({ applied: [style], skipped: ['/src/Foo.vue'] });
        await notifyWritten();

        expect(fetchFile).not.toHaveBeenCalled();
        expect(isStale()).toBe(false);
      });

      it('同一次熱更新裡，其他檔案套用成功不會讓失敗的檔案被忘記', async () => {
        fail('/src/Foo.vue');
        await vi.advanceTimersByTimeAsync(0);
        update({ failed: ['/src/App.vue'], applied: ['/src/Main.vue'] });
        await notifyWritten();

        expect(fetchFile).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/src\/App\.vue/));
        expect(isStale()).toBe(true);
      });

      it('專案設了 base 時，以帶著 base 的網址確認失敗的檔案', async () => {
        client.src = '/my-app/@vite/client';
        fail('/src/App.vue');
        await notifyWritten();

        expect(fetchFile).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/my-app\/src\/App\.vue\?import&/));
        expect(isStale()).toBe(true);
      });

      it('載入 Vite client 失敗時，改以錯誤遮罩判斷', async () => {
        importModule.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        fail('/src/Foo.vue');
        overlay.remove();
        await vi.advanceTimersByTimeAsync(0);
        await notifyWritten();

        expect(fetchFile).not.toHaveBeenCalled();
      });
    });

    it('頁面上沒有 Vite client 時，錯誤遮罩已經不在就不去載入失敗過的檔案，之後也不再追它', async () => {
      fail('/src/Foo.vue');
      overlay.remove();
      await notifyWritten();
      document.body.append(overlay);
      await notifyWritten();

      expect(fetchFile).not.toHaveBeenCalled();
      expect(isStale()).toBe(false);
    });

    it.each([
      ['404', () => new Response('', { status: 404 })],
      ['首頁的 HTML', () => new Response('', { headers: { 'content-type': 'text/html' } })],
    ])('已經刪除的檔案（Vite 回應%s）不影響其他檔案恢復；只剩它時不回報', async (_name, missing) => {
      fetchFile.mockImplementation(url => Promise.resolve(url.startsWith('/src/Gone.vue') ? missing() : script()));
      fail('/src/Gone.vue');
      await notifyWritten();

      expect(isStale()).toBe(false);

      fail('/src/Gone.vue');
      fail('/src/App.vue');
      await notifyWritten();

      expect(importModule).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/src\/App\.vue/));
      expect(isStale()).toBe(true);
    });

    it('沒有失敗過時不回報', async () => {
      console.log('[vite]', 1);
      await notifyWritten();

      expect(isStale()).toBe(false);
    });
  });

  it('未處理的 Promise rejection 以 error 傳給主站', () => {
    const event = Object.assign(new Event('unhandledrejection'), { reason: 'nope' });

    inject();
    dispatchEvent(event);

    expect(postMessage).toHaveBeenCalledWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: 'Uncaught (in promise) nope' },
      PARENT_ORIGIN,
    );
  });

  it('以 DOM Event reject 的 Promise（例如 img.onerror = reject）顯示事件的種類', () => {
    const event = Object.assign(new Event('unhandledrejection'), { reason: new Event('error') });

    inject();
    dispatchEvent(event);

    expect(postMessage).toHaveBeenCalledWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: 'Uncaught (in promise) Event {type: "error"}' },
      PARENT_ORIGIN,
    );
  });

  it('以沒有原型的物件 reject 的 Promise 照常回報', () => {
    const reason = Object.assign(Object.create(null) as Record<string, unknown>, { n: 1n });
    const event = Object.assign(new Event('unhandledrejection'), { reason });

    inject();

    expect(() => dispatchEvent(event)).not.toThrow();
    expect(postMessage).toHaveBeenCalledWith(
      { source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: 'Uncaught (in promise) [object Object]' },
      PARENT_ORIGIN,
    );
  });

  it('頁面自己宣告了全域的 HTMLScriptElement 時，模組載入失敗只回報頁面出過錯，不多出別的錯誤', () => {
    inject();

    const script = Object.assign(document.createElement('script'), { type: 'module' });

    document.head.append(script);
    onTestFinished(() => script.remove());
    withPageGlobal('HTMLScriptElement', () => script.dispatchEvent(new Event('error')));

    // 監聽器自己丟錯的話，會多出一則使用者沒寫過的錯誤訊息
    expect(postMessage.mock.calls.map(([data]) => data.type)).toEqual(['crash']);
  });

  describe('回報頁面出過錯', () => {
    const CRASH_REPORT = { source: PREVIEW_BRIDGE_SOURCE, type: 'crash', message: '' };

    it.each([
      [
        'Vue 熱更新失敗',
        () => {
          console.warn('[HMR] Something went wrong during Vue component hot-reload. Full reload required.');
        },
      ],
      ['未捕捉的錯誤', () => dispatchEvent(new ErrorEvent('error', { message: 'boom' }))],
      ['未處理的 rejection', () => dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'boom' }))],
    ])('%s時回報主站', (_, fail) => {
      inject();
      fail();

      expect(postMessage).toHaveBeenCalledWith(CRASH_REPORT, PARENT_ORIGIN);
      expect(isPreviewCrashReport(CRASH_REPORT)).toBe(true);
    });

    it('一般的警告與錯誤訊息不算', () => {
      inject();
      console.warn('careful');
      console.error(new Error('handled'));

      expect(postMessage).not.toHaveBeenCalledWith(CRASH_REPORT, PARENT_ORIGIN);
    });

    it('格式不符的資料不是回報', () => {
      expect(isPreviewCrashReport({ type: 'crash' })).toBe(false);
      expect(isPreviewCrashReport({ source: PREVIEW_BRIDGE_SOURCE, type: 'error', message: '' })).toBe(false);
      expect(isPreviewCrashReport(null)).toBe(false);
    });
  });

  it('沒有寫入主站來源的原始腳本不做任何事', () => {
    const original = console.log;

    vi.stubGlobal('parent', { postMessage });
    // eslint-disable-next-line sonarjs/code-eval -- 要執行的就是腳本文字本身
    new Function(clientScript)();

    expect(console.log).toBe(original);
    expect(addEventListener).not.toHaveBeenCalled();
  });

  it('預覽頁不是嵌在主站裡（使用者直接開預覽網址）時不做任何事', () => {
    const original = console.log;

    inject({ embedded: false, keepLoadReport: true });

    expect(console.log).toBe(original);
    expect(addEventListener).not.toHaveBeenCalled();
  });
});
