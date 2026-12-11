import { getBaseName, getExtension } from '@/utils/project-path';

interface FileIcon {
  /** Font Awesome 圖示名稱 */
  icon: string;
  /** 圖示顏色的 Tailwind class */
  colorClass: string;
}

const DEFAULT_ICON: FileIcon = { icon: 'fa-regular fa-file', colorClass: 'text-gray-400' };
const SCRIPT_ICON: FileIcon = { icon: 'fa-brands fa-js', colorClass: 'text-yellow-400' };
const REACT_ICON: FileIcon = { icon: 'fa-brands fa-react', colorClass: 'text-sky-400' };
const STYLE_ICON: FileIcon = { icon: 'fa-brands fa-css3-alt', colorClass: 'text-blue-400' };
const CONFIG_ICON: FileIcon = { icon: 'fa-solid fa-gear', colorClass: 'text-gray-400' };

const ICONS_BY_NAME = new Map<string, FileIcon>([
  ['package.json', { icon: 'fa-brands fa-npm', colorClass: 'text-red-400' }],
]);

const ICONS_BY_EXTENSION = new Map<string, FileIcon>([
  ['vue', { icon: 'fa-brands fa-vuejs', colorClass: 'text-emerald-400' }],
  ['tsx', REACT_ICON],
  ['jsx', REACT_ICON],
  ['js', SCRIPT_ICON],
  ['mjs', SCRIPT_ICON],
  ['cjs', SCRIPT_ICON],
  ['ts', { icon: 'fa-solid fa-code', colorClass: 'text-blue-500' }],
  ['html', { icon: 'fa-brands fa-html5', colorClass: 'text-orange-400' }],
  ['css', STYLE_ICON],
  ['scss', STYLE_ICON],
  ['sass', STYLE_ICON],
  ['less', STYLE_ICON],
  ['md', { icon: 'fa-brands fa-markdown', colorClass: 'text-gray-300' }],
  ['json', CONFIG_ICON],
  ['yaml', CONFIG_ICON],
  ['yml', CONFIG_ICON],
]);

/** 依檔名（優先）或副檔名決定檔案樹上顯示的圖示 */
export function getFileIcon(path: string): FileIcon {
  return ICONS_BY_NAME.get(getBaseName(path)) ?? ICONS_BY_EXTENSION.get(getExtension(path)) ?? DEFAULT_ICON;
}
