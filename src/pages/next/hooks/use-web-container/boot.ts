import { WebContainer } from '@webcontainer/api';

let bootPromise: Promise<WebContainer> | null = null;
/** 上一個實例的關閉進度 */
let closing: Promise<void> = Promise.resolve();

/**
 * 同一份文件同時只能有一個 WebContainer 實例，重複呼叫 `WebContainer.boot` 會直接拋錯，
 * 因此以模組層級的 Promise 共用同一次開機，並等上一個實例關閉後才開下一個。
 * `coep` 必須與文件的 COEP header 一致（vercel.json、vite.config.ts 皆為 credentialless）。
 */
export function bootWebContainer() {
  bootPromise ??= closing.then(() => WebContainer.boot({ coep: 'credentialless', workdirName: 'project' }));

  return bootPromise;
}

/** 關閉目前的實例（含仍在開機中的），之後才能再次開機 */
export function resetWebContainer() {
  const booting = bootPromise;

  if (!booting) return;

  bootPromise = null;
  closing = booting.then(
    instance => instance.teardown(),
    () => {},
  );
}
