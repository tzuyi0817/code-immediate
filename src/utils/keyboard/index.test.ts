import { isImeKey } from '.';

describe('isImeKey', () => {
  it.each([
    ['組字中的按鍵算是在選字', { key: 'Enter', isComposing: true }, true],
    ['Safari 確認選字的 Enter 算是在選字（這時 isComposing 已是 false）', { key: 'Enter', keyCode: 229 }, true],
    ['一般的 Enter 不算', { key: 'Enter', keyCode: 13 }, false],
  ])('%s', (_name, init, expected) => {
    expect(isImeKey(new KeyboardEvent('keydown', init))).toBe(expected);
  });
});
