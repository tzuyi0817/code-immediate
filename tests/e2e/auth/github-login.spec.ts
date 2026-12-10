import { expect, test } from '@playwright/test';

const ACCOUNT = 'octocat';

test.describe('/next：GitHub 登入原型', () => {
  test('假設 A2：COOP same-origin 下，popup 加 BroadcastChannel 能回傳登入結果', async ({ page, context, baseURL }) => {
    // 以導向模擬後端：真實流程是 後端 /github → GitHub → 後端 callback → 導回前端首頁並帶上 token 與 account
    await context.route('**/github', route => {
      return route.fulfill({
        status: 302,
        headers: { location: `${baseURL}/?token=fake-jwt&id=1&account=${ACCOUNT}` },
      });
    });

    await page.goto('/next');
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);

    const popupOpened = page.waitForEvent('popup');

    await page.getByRole('button', { name: 'Log in with GitHub (prototype)' }).click();

    const popup = await popupOpened;
    const popupClosed = popup.waitForEvent('close');

    await expect(page.getByTestId('github-login-status')).toHaveText(`Logged in as ${ACCOUNT}`);
    // 回呼視窗廣播後會自行關閉
    await popupClosed;
  });
});
