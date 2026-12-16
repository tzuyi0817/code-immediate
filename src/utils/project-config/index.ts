import { parse, type ParseError } from 'jsonc-parser';
import { isString } from '@/utils/check-type';
import type { ProjectFile } from '@/types/project';

type JsonObject = Record<string, unknown>;

/** 語言服務需要的專案設定 */
export interface ProjectLanguageConfig {
  compilerOptions: JsonObject;
  dependencies: Record<string, string>;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * tsconfig.json 依 TypeScript 的慣例是 JSONC（可以有註解與尾逗號），package.json 則是嚴格的 JSON：
 * WebContainer 裡的 pnpm 不接受註解，放寬只會讓編輯器採用一份實際安裝時會被拒絕的設定。
 * 只有註解或空白的 tsconfig.json 也視為不合法：多半是全選刪除、還在編輯。
 */
function parseJsonc(content: string): unknown {
  const errors: ParseError[] = [];
  // 開頭的 BOM 與 tsc 一樣略過
  const value: unknown = parse(content.replace(/^\u{FEFF}/u, ''), errors, { allowTrailingComma: true });

  // 截斷的內容也會解析出部分結果，一定要看 errors
  if (errors.length > 0) throw new SyntaxError('tsconfig.json 不是合法的 JSONC');

  return value;
}

/** 讀取專案根目錄的設定檔；檔案不存在時回傳空物件，存在但不合法或不是物件時回傳 null */
function parseRootJson(files: readonly ProjectFile[], path: string): JsonObject | null {
  const content = files.find(file => file.path === path)?.content;

  if (content === undefined) return {};

  try {
    const parsed: unknown = path === 'tsconfig.json' ? parseJsonc(content) : JSON.parse(content);

    return isJsonObject(parsed) ? parsed : null;
  } catch {
    // 使用者正在編輯時，設定檔常常是暫時不合法的 JSON
    return null;
  }
}

function pickObject(source: JsonObject, key: string): JsonObject {
  const value = source[key];

  return isJsonObject(value) ? value : {};
}

/**
 * 專案 `package.json` 宣告的套件版本（dependencies 與 devDependencies 合併）。
 * 編輯器從 CDN 抓型別時依這裡的版本，才不會抓到與專案實際安裝不同大版本的型別。
 */
function pickDependencyVersions(packageJson: JsonObject): Record<string, string> {
  const declared = { ...pickObject(packageJson, 'dependencies'), ...pickObject(packageJson, 'devDependencies') };
  const versions = Object.entries(declared).filter((entry): entry is [string, string] => isString(entry[1]));

  return Object.fromEntries(versions);
}

/**
 * 一次讀出 tsconfig.json 的 compilerOptions（未經轉換的 JSON 值）與 package.json 的套件版本，供編輯器的型別檢查沿用。
 * 任一檔案存在但不是合法的 JSON 物件時回傳 null：多半是編輯到一半，呼叫端應維持目前的設定。
 */
export function readProjectLanguageConfig(files: readonly ProjectFile[]): ProjectLanguageConfig | null {
  const tsconfig = parseRootJson(files, 'tsconfig.json');
  const packageJson = parseRootJson(files, 'package.json');

  if (!tsconfig || !packageJson) return null;

  return {
    compilerOptions: pickObject(tsconfig, 'compilerOptions'),
    dependencies: pickDependencyVersions(packageJson),
  };
}
