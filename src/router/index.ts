import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { installCrossOriginIsolationGuard } from './cross-origin-isolation';

export const routes: Array<RouteRecordRaw> = [
  {
    path: '/:catchAll(.*)',
    redirect: '/',
  },
  {
    path: '/next/:id?',
    name: 'Next',
    component: () => import('@/pages/next/index.vue'),
    meta: { crossOriginIsolated: true },
  },
  {
    path: '/:id?',
    name: 'Home',
    component: () => import('@/pages/home/index.vue'),
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

installCrossOriginIsolationGuard(router);

export default router;
