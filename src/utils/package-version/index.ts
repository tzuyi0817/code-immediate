import { isObject, isString } from '@/utils/check-type';

const RESOLVE_API = 'https://data.jsdelivr.com/v1/package/resolve/npm';
const EXACT_VERSION_PATTERN = /^\d+\.\d+\.\d+$|^\d+\.\d+\.\d+-[\w.]+$/;
/** jsDelivr 解析得了的寫法：semver 範圍或 dist-tag；`workspace:`、`file:`、網址之類的不行 */
const RESOLVABLE_PATTERN = /^[\w.^~<>=|* -]+$/;

/** 向 jsDelivr 查詢某個範圍目前對應的確切版本；查不到或請求失敗時回傳 undefined */
async function resolveVersion(packageName: string, range: string) {
  try {
    const response = await fetch(`${RESOLVE_API}/${packageName}@${encodeURIComponent(range)}`);

    if (!response.ok) return;

    const data: unknown = await response.json();

    return isObject(data) && isString(data.version) ? data.version : undefined;
  } catch {
    // 離線或被擋下時不讓整個語言服務啟動失敗，這個套件改抓最新版就好
    return;
  }
}

/**
 * 把 package.json 宣告的版本範圍（`^1`、`latest`…）換成確切版本。
 *
 * 編輯器的型別是直接從 CDN 抓檔案，列出套件內容的 API 只接受確切版本，
 * 帶著範圍去查會整個失敗，結果是套件的子路徑（例如 `solid-js/web`）全都找不到型別。
 * 解析不出來的套件不放進結果，由呼叫端退回最新版。
 */
export async function pinDependencyVersions(dependencies: Record<string, string>) {
  const entries = await Promise.all(
    Object.entries(dependencies).map(async ([packageName, range]) => {
      if (EXACT_VERSION_PATTERN.test(range)) {
        return [packageName, range] as const;
      }

      if (!RESOLVABLE_PATTERN.test(range)) return;

      const version = await resolveVersion(packageName, range);

      return version === undefined ? undefined : ([packageName, version] as const);
    }),
  );

  return Object.fromEntries(entries.filter(entry => entry !== undefined));
}
