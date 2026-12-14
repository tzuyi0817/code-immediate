import { expect, test } from '@playwright/test';
import { NextPage } from '../pages/next-page';

test.describe('/next：跨檔的型別檢查與跳轉', () => {
  test('import 另一個檔案沒有匯出的名稱會標示錯誤，改對後消失', async ({ page }) => {
    const nextPage = new NextPage(page);
    const errors = page.locator('.monaco-editor .squiggly-error');

    await nextPage.goto();
    await nextPage.createFile('src', 'message.ts');
    await nextPage.replaceEditorContent("export const message = 'hello';\n");

    await nextPage.createFile('src', 'greet.ts');
    await nextPage.replaceEditorContent("import { missing } from './message';\n\nexport const greeting = missing;\n");

    await expect(errors.first()).toBeVisible({ timeout: 60_000 });

    await nextPage.replaceEditorContent("import { message } from './message';\n\nexport const greeting = message;\n");

    await expect(errors).toHaveCount(0);
  });

  test('對來自另一個檔案的名稱跳到定義，會開啟那個檔案', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();
    await nextPage.createFile('src', 'message.js');
    await nextPage.replaceEditorContent("export const message = 'hello';\n");

    await nextPage.openFile('main.js');
    // 結尾不換行，游標才會停在最後一個 message 上
    await nextPage.replaceEditorContent("import { message } from './message.js';\n\nmessage");

    await expect(async () => {
      await page.keyboard.press('F12');
      await expect(page.getByRole('tab', { name: 'message.js', selected: true })).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 60_000 });
  });
});
