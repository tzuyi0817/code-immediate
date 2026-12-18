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

  test('編輯後不等暫存完成就重新整理，最後的編輯仍在', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();
    await nextPage.waitForPreview();
    await nextPage.createFile('src', 'last.js');
    await nextPage.waitForDraftSaved();

    // 還在 debounce 期間：草稿只能靠離開頁面時寫進 IndexedDB 或 localStorage 的備援保住
    await nextPage.replaceEditorContent("export const last='typed-right-before-reload';\n");
    await expect(nextPage.main).toHaveAttribute('data-draft', 'pending');
    await page.reload();

    await expect(page.getByRole('tab', { name: 'last.js', selected: true })).toBeVisible();
    await expect(nextPage.editorContent).toContainText('typed-right-before-reload');
  });
});
