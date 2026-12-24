import { PARENT_ORIGIN, receiveFromHost, setupPreviewBridge } from '@/test-utils/preview-bridge';
import { createPreviewBridgeCommand, PREVIEW_BRIDGE_HOST_SOURCE, PREVIEW_BRIDGE_SOURCE } from '..';

describe('預覽頁內的橋接腳本', () => {
  const { inject, postMessage } = setupPreviewBridge();

  describe('主站送來的指令', () => {
    it('先回傳指令原文（echo），再執行並把結果以 log 傳回', () => {
      inject();
      receiveFromHost(createPreviewBridgeCommand('1 + 2'));

      expect(postMessage).toHaveBeenNthCalledWith(
        1,
        { source: PREVIEW_BRIDGE_SOURCE, type: 'echo', message: '1 + 2' },
        PARENT_ORIGIN,
      );
      expect(postMessage).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ type: 'log', message: '3', html: '<span class="number">3</span>' }),
        PARENT_ORIGIN,
      );
    });

    it.each([
      ['{a:1}', '{"a":1}'],
      ['  { a: 1, b: { c: 2 } }', '{"a":1,"b":{"c":2}}'],
      ['{}', '{}'],
      ['{ a: 1 } // 註解', '{"a":1}'],
      ['{ a: 1, b: 2 } ;', '{"a":1,"b":2}'],
    ])('以 { 開頭的物件 %s 當成物件，而不是程式區塊', (command, message) => {
      inject();
      receiveFromHost(createPreviewBridgeCommand(command));

      expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'log', message }), PARENT_ORIGIN);
    });

    it.each([
      ['{ let x = 1; x + 1 }', '2'],
      ['{ a: 1 }; 5', '5'],
    ])('以 { 開頭但不是物件的 %s 照程式區塊執行', (command, message) => {
      inject();
      receiveFromHost(createPreviewBridgeCommand(command));

      expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'log', message }), PARENT_ORIGIN);
    });

    it('以 { 開頭的指令只執行一次', () => {
      const count = vi.fn(() => 1);

      vi.stubGlobal('count', count);
      inject();
      receiveFromHost(createPreviewBridgeCommand('{ a: count() }'));

      expect(count).toHaveBeenCalledOnce();
    });

    it('指令執行失敗時把錯誤以 error 傳回', () => {
      inject();
      receiveFromHost(createPreviewBridgeCommand('notDefinedAnywhere'));

      expect(postMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'error', message: expect.stringContaining('notDefinedAnywhere') }),
        PARENT_ORIGIN,
      );
    });

    it('不是主站送來的（來源或視窗不符）不執行', () => {
      inject();
      receiveFromHost(createPreviewBridgeCommand('1 + 2'), { origin: 'https://evil.test' });
      receiveFromHost(createPreviewBridgeCommand('1 + 2'), { source: {} });

      expect(postMessage).not.toHaveBeenCalled();
    });

    it('格式不符的訊息（預覽頁自己的 postMessage）不執行', () => {
      inject();
      receiveFromHost({ type: 'command', value: '1 + 2' });
      receiveFromHost({ source: PREVIEW_BRIDGE_HOST_SOURCE, type: 'command', value: 42 });
      receiveFromHost(null);

      expect(postMessage).not.toHaveBeenCalled();
    });
  });
});
