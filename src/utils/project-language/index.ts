import { getExtension } from '@/utils/project-path';

const FALLBACK_LANGUAGE = 'plaintext';

/** 副檔名對應的 Monaco language id */
const LANGUAGE_BY_EXTENSION = new Map([
  ['html', 'html'],
  ['css', 'css'],
  ['scss', 'scss'],
  ['less', 'less'],
  ['sass', 'sass'],
  ['styl', 'stylus'],
  ['js', 'javascript'],
  ['mjs', 'javascript'],
  ['cjs', 'javascript'],
  ['ts', 'typescript'],
  ['mts', 'typescript'],
  ['cts', 'typescript'],
  ['jsx', 'jsx'],
  ['tsx', 'tsx'],
  ['vue', 'vue'],
  ['json', 'json'],
  ['md', 'markdown'],
  ['yaml', 'yaml'],
  ['yml', 'yaml'],
]);

/** 專案模式沒有語言選單，檔案用什麼語言開啟完全由副檔名決定 */
export function getLanguageFromPath(path: string) {
  return LANGUAGE_BY_EXTENSION.get(getExtension(path)) ?? FALLBACK_LANGUAGE;
}
