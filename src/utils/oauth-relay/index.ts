/**
 * GitHub 登入在 COOP `same-origin` 下的回傳管道（第一期原型，正式改寫在第五期）。
 *
 * 舊流程由開啟者輪詢 `popup.location` 並透過 `opener.postMessage` 回傳；
 * 但 /next 以 COOP `same-origin` 送出後，開到跨來源網址的 popup 會被放進另一個 browsing context group：
 * 開啟者拿到的視窗參照形同已關閉，popup 的 `opener` 也是 null，兩個方向都走不通。
 * `BroadcastChannel` 只看來源（origin），不受 browsing context group 影響，因此改由回呼頁主動廣播。
 */
import { isObject, isString } from '@/utils/check-type';

export const OAUTH_CHANNEL = 'code-immediate:github-oauth';

const MESSAGE_TYPE = 'oauth-result';
const DEFAULT_TIMEOUT = 120_000;

export interface OAuthResult {
  token: string;
  account: string;
}

interface RelayOptions {
  /** 回呼視窗的 `location.search` */
  search?: string;
  /** 回呼視窗的 `opener`；非 null 代表舊流程仍可運作，不需要介入 */
  opener?: unknown;
  /** 廣播後關閉回呼視窗 */
  close?: () => void;
}

interface WaitOptions {
  /** 等待上限（毫秒）。COOP 下無法得知 popup 是否已被使用者關閉，只能以逾時收尾 */
  timeout?: number;
}

function isOAuthMessage(data: unknown): data is OAuthResult {
  return isObject(data) && data.type === MESSAGE_TYPE && isString(data.token) && isString(data.account);
}

/** 後端登入成功後會導回 `${WEBSITE_URL}?token=…&id=…&account=…` */
export function parseOAuthResult(search: string): OAuthResult | null {
  const params = new URLSearchParams(search);
  const token = params.get('token');
  const account = params.get('account');

  if (!token || !account) return null;

  return { token, account };
}

/**
 * 在應用程式啟動時呼叫：若目前視窗是「失去 opener 的 OAuth 回呼視窗」，就把結果廣播出去並關閉自己。
 * 回傳 true 代表已處理，呼叫端不需要再掛載應用程式。
 */
export function relayOAuthCallback(options: RelayOptions = {}) {
  const { search = location.search, opener = globalThis.opener, close = () => globalThis.close() } = options;
  const result = parseOAuthResult(search);

  if (!result || opener) return false;

  const channel = new BroadcastChannel(OAUTH_CHANNEL);

  channel.postMessage({ type: MESSAGE_TYPE, ...result });
  channel.close();
  close();

  return true;
}

/** 等待回呼視窗廣播登入結果 */
export function waitForOAuthResult({ timeout = DEFAULT_TIMEOUT }: WaitOptions = {}) {
  return new Promise<OAuthResult>((resolve, reject) => {
    const channel = new BroadcastChannel(OAUTH_CHANNEL);
    const timer = setTimeout(() => {
      channel.close();
      reject(new Error('GitHub login timed out'));
    }, timeout);

    channel.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
      if (!isOAuthMessage(data)) return;

      clearTimeout(timer);
      channel.close();
      resolve({ token: data.token, account: data.account });
    });
  });
}
