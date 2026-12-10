import { createMemoryHistory, createRouter, type RouteRecordRaw } from 'vue-router';
import { routes as appRoutes } from '@/router';
import { installCrossOriginIsolationGuard } from '.';

/** 以空元件取代真實頁面：守衛只看 meta，載入 Monaco 等重量級頁面只會拖慢測試 */
const routes: RouteRecordRaw[] = appRoutes.map(route => {
  if (!route.component) return route;

  const { path, name, meta } = route;

  return { path, name, meta, component: { render: () => null } };
});

function setup() {
  const router = createRouter({ history: createMemoryHistory(), routes });
  const reload = vi.fn();

  installCrossOriginIsolationGuard(router, { reload });

  return { router, reload };
}

describe('installCrossOriginIsolationGuard', () => {
  it('首次載入 /next 時，不觸發整頁重新載入', async () => {
    const { router, reload } = setup();

    await router.push('/next');

    expect(reload).not.toHaveBeenCalled();
    expect(router.currentRoute.value.name).toBe('Next');
  });

  it('從舊路由切到 /next 時，中止 SPA 導航並整頁載入目標網址', async () => {
    const { router, reload } = setup();

    await router.push('/abc');
    await router.push('/next/123?foo=bar');

    expect(reload).toHaveBeenCalledExactlyOnceWith('/next/123?foo=bar');
    expect(router.currentRoute.value.fullPath).toBe('/abc');
  });

  it('從 /next 切回舊路由時，同樣整頁載入', async () => {
    const { router, reload } = setup();

    await router.push('/next');
    await router.push('/abc');

    expect(reload).toHaveBeenCalledExactlyOnceWith('/abc');
    expect(router.currentRoute.value.name).toBe('Next');
  });

  it('在同一側的路由之間切換時，維持 SPA 導航', async () => {
    const { router, reload } = setup();

    await router.push('/abc');
    await router.push('/def');
    expect(router.currentRoute.value.fullPath).toBe('/def');

    const next = setup();

    await next.router.push('/next');
    await next.router.push('/next/123');

    expect(reload).not.toHaveBeenCalled();
    expect(next.reload).not.toHaveBeenCalled();
    expect(next.router.currentRoute.value.fullPath).toBe('/next/123');
  });
});
