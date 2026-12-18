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

/**
 * 找出與專案內容原樣相同的樣板；有任何增刪改（含多出的空資料夾）就回傳 null。
 * `ignoredPaths` 是不算變更的檔案，例如安裝後才出現的 lockfile。
 *
 * 以內容比對而不另外記「有沒有改過」：重新整理後從草稿還原的專案也能得到一樣的答案，
 * 改了又改回去的也不會被當成有變更。
 */
export function findUnchangedTemplate(
  { files, folders }: ProjectEntries,
  ignoredPaths: readonly string[] = [],
): ProjectTemplate | null {
  if (folders.length > 0) return null;

  const paths = files.filter(file => !ignoredPaths.includes(file.path));
  const contents = new Map(paths.map(file => [file.path, file.content]));

  for (const [name, templateFiles] of Object.entries(PROJECT_TEMPLATES)) {
    if (templateFiles.length !== contents.size) continue;

    if (templateFiles.every(file => contents.get(file.path) === file.content)) {
      return name as ProjectTemplate;
    }
  }

  return null;
}
