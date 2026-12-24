/** 輸入法選字時的按鍵：這時的 Enter／Escape 是在確認或取消選字，不是送出或關閉 */
export function isImeKey(event: KeyboardEvent) {
  // Safari 這次 keydown 的 key 已是 'Enter'，只有 keyCode 仍是 229，無法改用 key 判斷
  // eslint-disable-next-line unicorn/prefer-keyboard-event-key
  return event.isComposing || event.keyCode === 229;
}
