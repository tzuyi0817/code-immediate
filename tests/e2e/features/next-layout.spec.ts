import { expect, test } from '@playwright/test';
import { NextPage } from '../pages/next-page';

test.describe('/next：欄寬拖曳', () => {
  test('拖曳分隔線可以調整檔案樹、編輯器與預覽的寬度', async ({ page }) => {
    const nextPage = new NextPage(page);
    const editor = page.getByRole('region', { name: 'Editor' });
    const preview = page.getByRole('region', { name: 'Preview' });
    const measure = async () => {
      const [filesBox, editorBox, previewBox] = await Promise.all([
        nextPage.files.boundingBox(),
        editor.boundingBox(),
        preview.boundingBox(),
      ]);

      return { files: filesBox?.width ?? 0, editor: editorBox?.width ?? 0, preview: previewBox?.width ?? 0 };
    };

    await nextPage.goto();
    await nextPage.openFile('counter.js');

    const before = await measure();

    await nextPage.dragDivider(0, 80);

    const middle = await measure();

    // 第一條分隔線：檔案樹變寬、編輯器變窄，預覽不受影響
    expect(middle.files).toBeGreaterThan(before.files + 20);
    expect(middle.editor).toBeLessThan(before.editor - 20);
    expect(middle.preview).toBeCloseTo(before.preview, 0);

    await nextPage.dragDivider(1, -80);

    const after = await measure();

    // 第二條分隔線：編輯器變窄、預覽變寬，檔案樹不受影響
    expect(after.editor).toBeLessThan(middle.editor - 20);
    expect(after.preview).toBeGreaterThan(before.preview + 20);
    expect(after.files).toBeCloseTo(middle.files, 0);

    // 編輯器跟著新的寬度重新排版，內容仍看得到
    await expect(nextPage.editorContent).toContainText('createCounter');
  });

  test('整頁剛好填滿視窗，最外層不會出現捲軸', async ({ page }) => {
    const nextPage = new NextPage(page);

    await nextPage.goto();
    await nextPage.openFile('counter.js');

    const overflow = await page.evaluate(() => {
      const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement;

      return { x: scrollWidth - clientWidth, y: scrollHeight - clientHeight };
    });

    expect(overflow).toEqual({ x: 0, y: 0 });
  });
});
