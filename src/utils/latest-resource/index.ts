export interface Disposable {
  dispose: () => void;
  /** 新的那份開始建立時呼叫，可重複呼叫：先撤下已不符合新參數、留著會誤導的部分（例如舊設定標出的錯誤），其餘留到新的建好 */
  retire?: () => void;
}

/**
 * 只保留最後一次要求建立的資源：新的那份建好才釋放目前那一份，建立失敗或卡住時目前那份照常可用。
 * 開始建立時先讓目前那份 `retire`：它的參數已經過時，會誤導人的部分不等新的建好就撤下。
 * 不等上一次建完才開始，所以一次卡住的建立不會擋住之後的重建；
 * 過時的那次建完時直接釋放，失敗也不再回報，只有最新一次的失敗交給呼叫端。
 */
export function createLatestResource<Options>(build: (options: Options) => Promise<Disposable>) {
  let generation = 0;
  let current: Disposable | null = null;

  return async function replace(options: Options) {
    generation += 1;

    const own = generation;

    current?.retire?.();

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
