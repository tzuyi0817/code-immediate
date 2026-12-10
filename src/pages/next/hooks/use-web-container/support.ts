/**
 * WebContainer 依賴 SharedArrayBuffer，而它只在 cross-origin isolated 的文件中可用。
 * 以能力偵測取代 UA 判斷：不支援 COEP credentialless 的瀏覽器（例如 Safari）即使送了 headers，
 * `crossOriginIsolated` 仍為 false，會自然落到「不支援」。
 */
export function isWebContainerSupported() {
  return typeof SharedArrayBuffer !== 'undefined' && crossOriginIsolated === true;
}
