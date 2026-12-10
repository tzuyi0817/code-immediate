import 'vue-router';

declare module 'vue-router' {
  interface RouteMeta {
    /** 此路由的文件是否以 COOP / COEP headers 送出（需與 vercel.json、vite.config.ts 的設定一致） */
    crossOriginIsolated?: boolean;
  }
}
