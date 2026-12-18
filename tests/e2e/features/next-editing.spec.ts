import { expect, test, type Locator, type Page } from '@playwright/test';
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

/** 打開 src 的新增輸入框，不輸入名稱就去點下方的 main.js */
async function abandonInputAndOpen(nextPage: NextPage, page: Page, open: (target: Locator) => Promise<void>) {
  await nextPage.goto();
  await expect(nextPage.fileTreeItem('main.js')).toBeVisible();

  await page.getByRole('button', { name: 'New file in src' }).click();
  await expect(page.getByRole('textbox', { name: 'New file name' })).toBeFocused();

  // 輸入框失焦關閉時，下方各列會上移；這次點擊仍要落在 main.js 上
  await open(nextPage.fileTreeItem('main.js'));

  await expect(page.getByRole('tab', { name: 'main.js', selected: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'New file name' })).toBeHidden();
}

test.describe('/next：檔案樹的輸入框', () => {
  test('按住一會兒才放開的點擊，也會開啟下方的檔案', async ({ page }) => {
    await abandonInputAndOpen(new NextPage(page), page, target => target.click({ delay: 300 }));
  });

  test.describe('觸控裝置', () => {
    test.use({ hasTouch: true });

    test('點一下下方的檔案就會開啟它', async ({ page }) => {
      await abandonInputAndOpen(new NextPage(page), page, target => target.tap());
    });
  });
});

test.describe('/next：檔案樹的點擊範圍', () => {
  test('點檔案列最左側的縮排空白處，也會開啟該檔案', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();

    // 縮排區塊滑過去會整列反白，點下去也要有反應
    await page.getByRole('treeitem', { name: 'main.js' }).click({ position: { x: 4, y: 10 } });

    await expect(page.getByRole('tab', { name: 'main.js', selected: true })).toBeVisible();
  });
});
