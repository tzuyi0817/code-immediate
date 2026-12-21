import { createApp, type Plugin } from 'vue';

/**
 * 在一個空的 app 裡執行 composable，讓它用得到生命週期（onUnmounted…）與 inject。
 * 回傳 composable 的結果與 app；要測卸載時的行為就呼叫 `app.unmount()`。
 *
 * @param composable 在 setup 裡執行的函式
 * @param plugins 掛載前要安裝的 plugin（例如 pinia）
 */
export function mountComposable<T>(composable: () => T, plugins: Plugin[] = []) {
  const results: T[] = [];

  const app = createApp({
    setup() {
      results.push(composable());

      return () => null;
    },
  });

  for (const plugin of plugins) {
    app.use(plugin);
  }

  app.mount(document.createElement('div'));

  const [result] = results;

  if (result === undefined) throw new Error('composable 尚未初始化');

  return { result, app };
}
