import { isString } from '@/utils/check-type';
import type { ProjectFile } from '@/types/project';

type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 讀取專案根目錄的 JSON 設定檔；檔案不存在、不是合法 JSON 或不是物件時回傳空物件 */
function readRootJson(files: readonly ProjectFile[], path: string): JsonObject {
  const content = files.find(file => file.path === path)?.content;

  if (content === undefined) return {};

  try {
    const parsed: unknown = JSON.parse(content);

    return isJsonObject(parsed) ? parsed : {};
  } catch {
    // 使用者正在編輯時，設定檔常常是暫時不合法的 JSON
    return {};
  }
}

function pickObject(source: JsonObject, key: string): JsonObject {
  const value = source[key];

  return isJsonObject(value) ? value : {};
}

/** 專案 `tsconfig.json` 的 compilerOptions（未經轉換的 JSON 值），供編輯器的型別檢查沿用 */
export function readCompilerOptions(files: readonly ProjectFile[]): JsonObject {
  return pickObject(readRootJson(files, 'tsconfig.json'), 'compilerOptions');
}

/**
 * 專案 `package.json` 宣告的套件版本（dependencies 與 devDependencies 合併）。
 * 編輯器從 CDN 抓型別時依這裡的版本，才不會抓到與專案實際安裝不同大版本的型別。
 */
export function readDependencyVersions(files: readonly ProjectFile[]): Record<string, string> {
  const packageJson = readRootJson(files, 'package.json');
  const declared = { ...pickObject(packageJson, 'dependencies'), ...pickObject(packageJson, 'devDependencies') };
  const versions = Object.entries(declared).filter((entry): entry is [string, string] => isString(entry[1]));

  return Object.fromEntries(versions);
}
