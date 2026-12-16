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

  test('切換樣板後，型別檢查改用新樣板的 tsconfig', async ({ page }) => {
    const nextPage = new NextPage(page);
    const errors = page.locator('.monaco-editor .squiggly-error');

    // 以預設的 ES6 樣板開機後切到 SolidJs；專案沒動過，不會跳出確認
    await nextPage.goto();
    await expect(nextPage.fileTreeItem('main.js')).toBeVisible();
    await nextPage.templateButton('SolidJs').click();
    await expect(nextPage.fileTreeItem('App.tsx')).toBeVisible();

    await nextPage.createFile('src', 'Check.tsx');
    // 第一行在任何設定下都是錯誤，用來確認語言服務已就緒；
    // 第二行只在沿用 ES6 的設定（沒有 jsxImportSource: 'solid-js'）時，才會因為沒有 JSX 型別而報錯
    await nextPage.replaceEditorContent(
      'export const answer: number = \'x\';\nexport const element = <div class="x" />;\n',
    );

    await expect(errors.first()).toBeVisible({ timeout: 60_000 });
    await expect(errors).toHaveCount(1, { timeout: 60_000 });
  });
});
