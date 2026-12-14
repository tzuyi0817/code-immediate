import { toError } from '.';

describe('toError', () => {
  it('Error 原樣回傳', () => {
    const error = new TypeError('boom');

    expect(toError(error)).toBe(error);
  });

  it('其他值包成帶有其字串形式的 Error', () => {
    expect(toError('boom')).toEqual(new Error('boom'));
    expect(toError(404)).toEqual(new Error('404'));
  });
});
