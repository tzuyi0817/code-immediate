import { expect, test } from '@playwright/test';
import { NextPage } from '../pages/next-page';

test.describe('/next：未存檔內容的本地暫存', () => {
  test('重新整理後，新增的檔案、編輯的內容與 lockfile 仍在', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();
    await nextPage.waitForPreview();
    await expect(nextPage.fileTreeItem('pnpm-lock.yaml')).toBeVisible();

    await nextPage.createFile('src', 'draft.js');
    await nextPage.replaceEditorContent("export const draft='kept-after-reload';\n");
    await nextPage.waitForDraftSaved();

    await page.reload();

    // 開機完成前就該看得到：內容來自草稿，不是重新安裝的結果
    await expect(page.getByRole('tab', { name: 'draft.js', selected: true })).toBeVisible();
    await expect(nextPage.editorContent).toContainText('kept-after-reload');
    await expect(nextPage.fileTreeItem('pnpm-lock.yaml')).toBeVisible();
    await expect(nextPage.main).toHaveAttribute('data-lockfile', 'pending');
  });
});
