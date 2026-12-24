/* eslint-disable no-console -- 模擬 Vite client 印出的訊息 */
import { PARENT_ORIGIN } from '@/test-utils/preview-bridge';
import { notifyWritten, setupPreviewRecovery, setupPreviewRecoveryWithVite } from '@/test-utils/preview-recovery';

describe('預覽頁內的橋接腳本：熱更新失敗後恢復預覽', () => {
  describe('頁面上沒有 Vite client 時', () => {
    const { postMessage, importModule, fetchFile, script, overlay, fail, isStale } = setupPreviewRecovery();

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

  describe('頁面上有 Vite client 時', () => {
    const { importModule, fetchFile, overlay, client, on, fail, update, isStale } = setupPreviewRecoveryWithVite();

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
        ['後續的更新才有檔案被略過', { applied: [shared] }, { applied: ['/src/Good.tsx'], skipped: ['/src/Foo.tsx'] }],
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
});
