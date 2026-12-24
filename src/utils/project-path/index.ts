const SEPARATOR = '/';
/**
 * 不屬於專案內容的資料夾：安裝產物與版本控制資料。
 * 與檔案系統同步時一律略過，所以也不允許使用者在專案裡建立，否則建立的檔案會被同步當成「檔案系統刪掉了」。
 */
export const EXCLUDED_DIRECTORIES: readonly string[] = ['node_modules', '.git'];
/** 不會存進專案、也不允許使用者自行建立的目錄名稱 */
const RESERVED_SEGMENTS = new Set(['.', '..', ...EXCLUDED_DIRECTORIES]);
/** 在常見檔案系統上不合法的字元 */
const FORBIDDEN_CHARACTERS = new Set(String.raw`\:*?"<>|`);
const FIRST_PRINTABLE_CODE_POINT = 32;

function isValidSegment(segment: string) {
  if (!segment || segment !== segment.trim() || RESERVED_SEGMENTS.has(segment)) return false;

  return [...segment].every(character => {
    return !FORBIDDEN_CHARACTERS.has(character) && (character.codePointAt(0) ?? 0) >= FIRST_PRINTABLE_CODE_POINT;
  });
}

/**
 * 把使用者輸入的路徑整理成專案內部使用的形式：
 * 相對於專案根目錄、以 `/` 分隔、頭尾不帶 `/`。只做整理，不判斷是否合法。
 */
export function normalizePath(input: string) {
  const segments = input.trim().replaceAll('\\', SEPARATOR).split(SEPARATOR).filter(Boolean);
  const withoutCurrentDir = segments[0] === '.' ? segments.slice(1) : segments;

  return withoutCurrentDir.join(SEPARATOR);
}

/** 路徑是否為合法的內部形式（已正規化、每一段都是合法名稱） */
export function isValidPath(path: string) {
  return path.split(SEPARATOR).every(isValidSegment);
}

export function getDirName(path: string) {
  const index = path.lastIndexOf(SEPARATOR);

  return index === -1 ? '' : path.slice(0, index);
}

export function getBaseName(path: string) {
  return path.slice(path.lastIndexOf(SEPARATOR) + 1);
}

/** 小寫、不含 `.` 的副檔名；`.gitignore` 這類只有開頭一個點的檔名視為沒有副檔名 */
export function getExtension(path: string) {
  const baseName = getBaseName(path);
  const index = baseName.lastIndexOf('.');

  return index <= 0 ? '' : baseName.slice(index + 1).toLowerCase();
}

/** 由外到內列出路徑的每一層上層資料夾 */
export function getAncestors(path: string) {
  const segments = path.split(SEPARATOR).slice(0, -1);

  return segments.map((_, index) => segments.slice(0, index + 1).join(SEPARATOR));
}

/** `path` 是否位於 `folder` 底下（不含 `folder` 本身） */
export function isInside(path: string, folder: string) {
  return path.startsWith(`${folder}${SEPARATOR}`);
}
