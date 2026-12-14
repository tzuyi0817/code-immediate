import { debounce } from '.';

describe('debounce', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs once with the latest arguments after the delay', () => {
    const fun = vi.fn<(value: string) => void>();
    const debounced = debounce(fun, 100);

    debounced('a');
    vi.advanceTimersByTime(99);
    debounced('b');
    vi.advanceTimersByTime(99);

    expect(fun).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(fun).toHaveBeenCalledExactlyOnceWith('b');
  });

  it('cancel drops the pending call', () => {
    const fun = vi.fn<() => void>();
    const debounced = debounce(fun, 100);

    debounced();
    debounced.cancel();
    vi.advanceTimersByTime(100);

    expect(fun).not.toHaveBeenCalled();
  });

  it('can be called again after cancel', () => {
    const fun = vi.fn<() => void>();
    const debounced = debounce(fun, 100);

    debounced();
    debounced.cancel();
    debounced();
    vi.advanceTimersByTime(100);

    expect(fun).toHaveBeenCalledOnce();
  });
});
