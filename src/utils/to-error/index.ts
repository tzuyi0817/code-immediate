/** 把 catch 到的未知值整理成 Error；本來就是 Error 時原樣回傳 */
export function toError(reason: unknown) {
  return reason instanceof Error ? reason : new Error(String(reason));
}
