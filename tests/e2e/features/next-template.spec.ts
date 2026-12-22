import { expect, test } from '@playwright/test';
import { NextPage } from '../pages/next-page';

test.describe('/next：切換樣板', () => {
  test('有未存檔的變更時先以彈窗確認，確認後整個專案換成新樣板並重新開機', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();
    await nextPage.waitForPreview();
    await expect(nextPage.templateButton('ES6')).toHaveAttribute('aria-pressed', 'true');

    await nextPage.createFile('src', 'draft.js');
    await nextPage.templateButton('Vue').click();

    // 取消：專案原封不動，預覽也還在
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByText('Your unsaved changes will be lost.')).toBeHidden();
    await expect(nextPage.fileTreeItem('draft.js')).toBeVisible();
    await expect(nextPage.previewFrame).toBeVisible();

    await nextPage.templateButton('Vue').click();
    await page.getByRole('button', { name: 'Replace', exact: true }).click();

    await expect(nextPage.fileTreeItem('App.vue')).toBeVisible();
    await expect(nextPage.fileTreeItem('draft.js')).toBeHidden();
    // 只數編輯器的分頁：底部面板的 Terminal、Console 也是 tab
    await expect(page.getByRole('tablist', { name: 'Open files' }).getByRole('tab')).toHaveCount(0);

    // 重新安裝 Vue 的依賴後，預覽顯示的是新樣板
    await nextPage.waitForPreview();
    await expect(nextPage.preview.locator('#app')).not.toBeEmpty();
    await expect(nextPage.templateButton('Vue')).toHaveAttribute('aria-pressed', 'true');
  });
});
