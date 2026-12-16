import { createLatestResource } from '.';

function createResource() {
  return { dispose: vi.fn() };
}

describe('createLatestResource', () => {
  it('以新的參數重建時，先釋放已建好的那一份', async () => {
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
