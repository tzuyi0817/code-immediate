import { notifyWritten, setupPreviewRecoveryWithVite } from '@/test-utils/preview-recovery';

describe('預覽頁內的橋接腳本：確認失敗的檔案時的錯誤遮罩', () => {
  const { importModule, overlay, createError, describeError, emit, fail, update } = setupPreviewRecoveryWithVite();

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
});
