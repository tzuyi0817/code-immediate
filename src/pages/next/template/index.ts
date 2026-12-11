import { ES6_TEMPLATE } from './es6';
import { REACT_TEMPLATE } from './react';
import { RXJS_TEMPLATE } from './rxjs';
import { SOLID_TEMPLATE } from './solid';
import { VUE_TEMPLATE } from './vue';
import type { ProjectEntries, ProjectFile } from '@/types/project';

/** 每個模板都是一份完整的 Vite 專案；不附 lockfile，由 pnpm 在 WebContainer 內產生 */
export const PROJECT_TEMPLATES = {
  ES6: ES6_TEMPLATE,
  Vue: VUE_TEMPLATE,
  React: REACT_TEMPLATE,
  SolidJs: SOLID_TEMPLATE,
  RxJS: RXJS_TEMPLATE,
} as const satisfies Record<string, readonly ProjectFile[]>;

export type ProjectTemplate = keyof typeof PROJECT_TEMPLATES;

export const DEFAULT_PROJECT_TEMPLATE: ProjectTemplate = 'ES6';

/** 取得模板的初始專案內容；每次回傳新的物件，避免不同專案共用同一份參考 */
export function createTemplateEntries(template: ProjectTemplate): ProjectEntries {
  return { files: PROJECT_TEMPLATES[template].map(file => ({ ...file })), folders: [] };
}
