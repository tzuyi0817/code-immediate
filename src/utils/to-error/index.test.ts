import { toError } from '.';

describe('toError', () => {
  it('returns an Error as is', () => {
    const error = new TypeError('boom');

    expect(toError(error)).toBe(error);
  });

  it('wraps anything else in an Error carrying its string form', () => {
    expect(toError('boom')).toEqual(new Error('boom'));
    expect(toError(404)).toEqual(new Error('404'));
  });
});
