import { createLatestResource } from '.';

function createResource() {
  return { dispose: vi.fn() };
}

describe('createLatestResource', () => {
  it('新的那份建好後，釋放原本那一份', async () => {
    const first = createResource();
    const second = createResource();
    const build = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const replace = createLatestResource(build);

    await replace('a');
    await replace('b');

    expect(build).toHaveBeenNthCalledWith(2, 'b');
    expect(first.dispose).toHaveBeenCalledOnce();
    expect(second.dispose).not.toHaveBeenCalled();
  });

  it('新的那份還在建立時，目前那份要等它建好才釋放', async () => {
    const current = createResource();
    const pending = Promise.withResolvers<ReturnType<typeof createResource>>();
    const build = vi.fn().mockResolvedValueOnce(current).mockReturnValueOnce(pending.promise);
    const replace = createLatestResource(build);

    await replace('a');

    const next = replace('b');

    expect(current.dispose).not.toHaveBeenCalled();

    pending.resolve(createResource());
    await next;

    expect(current.dispose).toHaveBeenCalledOnce();
  });

  it('新的那份建立失敗時，目前那份不被釋放並回報錯誤', async () => {
    const current = createResource();
    const build = vi.fn().mockResolvedValueOnce(current).mockRejectedValueOnce(new Error('offline'));
    const replace = createLatestResource(build);

    await replace('a');

    await expect(replace('b')).rejects.toThrow('offline');
    expect(current.dispose).not.toHaveBeenCalled();
  });

  it('建立途中又要求重建時，不等上一份建完；上一份建完後立刻釋放', async () => {
    const slow = Promise.withResolvers<ReturnType<typeof createResource>>();
    const stale = createResource();
    const latest = createResource();
    const build = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValueOnce(latest);
    const replace = createLatestResource(build);

    const first = replace('a');

    await replace('b');

    expect(build).toHaveBeenCalledTimes(2);

    slow.resolve(stale);
    await first;

    expect(stale.dispose).toHaveBeenCalledOnce();
    expect(latest.dispose).not.toHaveBeenCalled();
  });

  it('上一次建立一直沒有結果，也不會擋住之後的重建', async () => {
    const latest = createResource();
    const build = vi
      .fn()
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce(latest);
    const replace = createLatestResource(build);

    void replace('a');
    await replace('b');

    expect(build).toHaveBeenNthCalledWith(2, 'b');
  });

  it('最新一次建立失敗時回報錯誤；過時的那次失敗則不回報', async () => {
    const slow = Promise.withResolvers<ReturnType<typeof createResource>>();
    const build = vi.fn().mockReturnValueOnce(slow.promise).mockRejectedValueOnce(new Error('latest failed'));
    const replace = createLatestResource(build);

    const first = replace('a');

    await expect(replace('b')).rejects.toThrow('latest failed');

    slow.reject(new Error('stale failed'));

    await expect(first).resolves.toBeUndefined();
  });
});
