import { PREVIEW_BRIDGE_SOURCE } from '@/utils/preview-bridge';

/** 預覽頁的橋接腳本傳回主站的訊息；html 只有 console 的輸出才附 */
export function createPreviewBridgeMessage(type: string, message: string, html?: string) {
  return { source: PREVIEW_BRIDGE_SOURCE, type, message, html };
}
