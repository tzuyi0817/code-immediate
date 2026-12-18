import { debounce } from '.';

describe('debounce', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('延遲後以最新的參數執行一次', () => {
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

  it('cancel 會丟棄等待中的呼叫', () => {
    const fun = vi.fn<() => void>();
    const debounced = debounce(fun, 100);

    debounced();
    debounced.cancel();
    vi.advanceTimersByTime(100);

    expect(fun).not.toHaveBeenCalled();
  });

  it('cancel 之後可以再次呼叫', () => {
    const fun = vi.fn<() => void>();
    const debounced = debounce(fun, 100);

    debounced();
    debounced.cancel();
    debounced();
    vi.advanceTimersByTime(100);

    expect(fun).toHaveBeenCalledOnce();
  });
});
