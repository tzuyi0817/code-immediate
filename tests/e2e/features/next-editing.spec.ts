import { expect, test } from '@playwright/test';
import { NextPage } from '../pages/next-page';

test.describe('/next：編輯內容同步到預覽', () => {
  test('新增檔案並從既有檔案 import，預覽隨之更新', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();
    await nextPage.waitForPreview();
    await expect(nextPage.preview.getByRole('heading', { name: 'Hello WebContainer' })).toBeVisible();

    await nextPage.createFile('src', 'message.js');
    await nextPage.replaceEditorContent("export const message = 'Hello from a new file';\n");

    await nextPage.openFile('main.js');
    await nextPage.replaceEditorContent(
      "import { message } from './message.js';\n\ndocument.querySelector('#app').innerHTML = `<h1>${message}</h1>`;\n",
    );

    await expect(nextPage.preview.getByRole('heading', { name: 'Hello from a new file' })).toBeVisible();
  });

  test('開機完成前的編輯會反映在預覽', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();
    await nextPage.openFile('main.js');
    await nextPage.replaceEditorContent(
      "document.querySelector('#app').innerHTML = '<h1>Edited while booting</h1>';\n",
    );

    await nextPage.waitForPreview();

    await expect(nextPage.preview.getByRole('heading', { name: 'Edited while booting' })).toBeVisible();
  });
});
