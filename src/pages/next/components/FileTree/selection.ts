import type { InjectionKey, Ref } from 'vue';

/**
 * 檔案樹裡最後點選的那一列（檔案或資料夾）的路徑。
 * 觸控裝置沒有 hover，動作按鈕只在這一列顯示；其餘列收起不佔位，把寬度讓給檔名，也不會誤觸隱形的按鈕。
 */
export const SELECTED_PATH_KEY: InjectionKey<Ref<string | null>> = Symbol('file-tree-selected-path');
