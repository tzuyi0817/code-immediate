export interface Disposable {
  dispose: () => void;
}

/**
 * 只保留最後一次要求建立的資源：每次呼叫都會釋放目前那一份，並以新的參數建立。
 * 不等上一次建完才開始，所以一次卡住的建立不會擋住之後的重建；
 * 過時的那次建完時直接釋放，失敗也不再回報，只有最新一次的失敗交給呼叫端。
 */
export function createLatestResource<Options>(build: (options: Options) => Promise<Disposable>) {
  let generation = 0;
  let current: Disposable | null = null;

  return async function replace(options: Options) {
    generation += 1;

    const own = generation;

    current?.dispose();
    current = null;

    try {
      const resource = await build(options);

      if (own === generation) {
        current = resource;
      } else {
        resource.dispose();
      }
    } catch (error) {
      if (own === generation) throw error;
    }
  };
}
