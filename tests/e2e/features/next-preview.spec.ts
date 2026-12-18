import { expect, test } from '@playwright/test';
import { NextPage } from '../pages/next-page';

const COEP_BLOCKED_PATTERN = /Cross-Origin-Embedder-Policy|ERR_BLOCKED_BY_RESPONSE/i;

test.describe('/next：WebContainer 開機與預覽', () => {
  test('開機 → 安裝 → 預覽出現，且預覽內的相對 import 可運作', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();
    await nextPage.waitForPreview();

    await expect(nextPage.preview.getByRole('heading', { name: 'Hello WebContainer' })).toBeVisible();

    // 按鈕的行為來自 counter.js，能互動代表 main.js → counter.js 的相對 import 有被解析
    const counter = nextPage.preview.getByRole('button', { name: /count is/ });

    await counter.click();
    await expect(counter).toHaveText('count is 1');
  });

  test('假設 A1：pnpm 在 WebContainer 內可用，並寫出可讀回的 pnpm-lock.yaml', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();
    await nextPage.waitForPreview();

    await expect(nextPage.main).toHaveAttribute('data-lockfile', 'written');
  });

  test('假設 A3：預覽網址與主站不同來源', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();
    await nextPage.waitForPreview();

    expect(await nextPage.previewOrigin()).not.toBe(new URL(page.url()).origin);
  });

  test('假設 A4：從舊路由以 SPA 方式切到 /next 會改為整頁載入，載入後才處於隔離狀態', async ({ page }) => {
    const nextPage = new NextPage(page);

    await page.goto('/');
    expect(await nextPage.isCrossOriginIsolated()).toBe(false);

    // 以 app 自己的 router 做 SPA 導航（介面上還沒有通往 /next 的連結），這條路不會重新向伺服器要文件
    const reloaded = page.waitForEvent('load');

    await page.evaluate(() => {
      const app = Reflect.get(document.querySelector('#app') ?? {}, '__vue_app__');

      app.config.globalProperties.$router.push('/next');
    });
    await reloaded;

    await expect(page).toHaveURL(/\/next$/);
    expect(await nextPage.isCrossOriginIsolated()).toBe(true);
  });

  test('假設 A5：COEP credentialless 下，Shiki、jsdelivr 與 Monaco worker 都能載入', async ({ page }) => {
    const nextPage = new NextPage(page);
    const failedRequests: string[] = [];
    const blockedMessages: string[] = [];
    const pageErrors: string[] = [];

    page.on('requestfailed', request => {
      failedRequests.push(`${request.url()} ${request.failure()?.errorText ?? ''}`);
    });
    page.on('console', message => {
      if (COEP_BLOCKED_PATTERN.test(message.text())) blockedMessages.push(message.text());
    });
    // worker 載入失敗時，Monaco 會讓一個 Event 成為未捕捉的錯誤
    page.on('pageerror', error => pageErrors.push(String(error)));

    const typescriptFromCdn = page.waitForResponse(response => {
      return response.url().startsWith('https://cdn.jsdelivr.net/npm/typescript') && response.ok();
    });
    // 同一個檔名會先被主執行緒當成一般模組匯入一次，真正的 worker 腳本請求要看 sec-fetch-dest
    const waitForWorker = (name: string) => {
      return page.waitForResponse(async response => {
        if (!response.url().includes(name)) return false;

        const headers = await response.request().allHeaders();

        return headers['sec-fetch-dest'] === 'worker';
      });
    };
    const editorWorker = waitForWorker('editor.worker');
    const languageWorker = waitForWorker('vue.worker');

    await nextPage.goto();
    await typescriptFromCdn;
    // main.ts 在 initMonacoEditor（含 Shiki 高亮器）完成後才掛載 app，頁面出現即代表初始化成功
    await expect(nextPage.main).toBeVisible();

    // /next 的型別檢查由 volar 的 worker（vue.worker）負責，Monaco 內建的 ts worker 不會啟動
    await nextPage.openFile('main.js');

    expect((await editorWorker).headers()['cross-origin-embedder-policy']).toBe('credentialless');
    expect((await languageWorker).headers()['cross-origin-embedder-policy']).toBe('credentialless');
    // 語法檢查由這個 worker 提供：寫一個型別錯誤，出現錯誤標記就代表 worker 真的在運作
    await page.locator('.monaco-editor .view-lines').click();
    await nextPage.pressEditorShortcut('Home');
    await page.keyboard.type('const broken = ;\n');
    await expect(page.locator('.monaco-editor .squiggly-error').first()).toBeVisible();

    expect(failedRequests.filter(entry => !entry.includes('webcontainer'))).toEqual([]);
    expect(blockedMessages).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
