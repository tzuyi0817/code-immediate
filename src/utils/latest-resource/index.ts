export interface Disposable {
  dispose: () => void;
}

/**
 * 只保留最後一次要求建立的資源：新的那份建好才釋放目前那一份，建立失敗或卡住時目前那份照常可用。
 * 不等上一次建完才開始，所以一次卡住的建立不會擋住之後的重建；
 * 過時的那次建完時直接釋放，失敗也不再回報，只有最新一次的失敗交給呼叫端。
 */
export function createLatestResource<Options>(build: (options: Options) => Promise<Disposable>) {
  let generation = 0;
  let current: Disposable | null = null;

  return async function replace(options: Options) {
    generation += 1;

    const own = generation;

    try {
      const resource = await build(options);

      if (own === generation) {
        current?.dispose();
        current = resource;
      } else {
        resource.dispose();
      }
    } catch (error) {
      if (own === generation) throw error;
    }
  };
}
