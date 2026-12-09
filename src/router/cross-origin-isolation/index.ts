import { START_LOCATION, type RouteLocationNormalized, type Router } from 'vue-router';

interface GuardOptions {
  /** 以整頁載入的方式前往目標網址；預設為 `location.assign` */
  reload?: (href: string) => void;
}

function isIsolatedRoute(route: RouteLocationNormalized) {
  return route.meta.crossOriginIsolated === true;
}

/**
 * COOP / COEP 只在「文件載入當下」由回應 headers 決定，SPA 導航不會重新套用。
 * 因此跨越「需要隔離的路由」與「一般路由」的邊界時，必須中止 SPA 導航並改為整頁載入，
 * 否則 /next 拿不到 `crossOriginIsolated`（WebContainer 無法開機），
 * 反向則會讓舊頁面殘留在隔離環境（popup 登入等流程失效）。
 */
export function installCrossOriginIsolationGuard(router: Router, options: GuardOptions = {}) {
  const { reload = (href: string) => location.assign(href) } = options;

  router.beforeEach((to, from) => {
    if (from === START_LOCATION) return true;

    if (isIsolatedRoute(to) === isIsolatedRoute(from)) return true;

    reload(router.resolve(to).href);

    return false;
  });
}
