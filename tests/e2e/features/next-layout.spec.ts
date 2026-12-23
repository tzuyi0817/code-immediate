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

  test.describe('瀏覽器視窗比螢幕小', () => {
    test.use({ viewport: { width: 1280, height: 720 }, screen: { width: 2560, height: 1440 } });

    test('分隔線跟著游標移動，不會落後', async ({ page }) => {
      const nextPage = new NextPage(page);
      const divider = page.getByTitle('drag').first();

      await nextPage.goto();
      await expect(nextPage.fileTreeItem('main.js')).toBeVisible();

      const before = await divider.boundingBox();

      await nextPage.dragDivider(0, 100);

      const after = await divider.boundingBox();

      expect((after?.x ?? 0) - (before?.x ?? 0)).toBeCloseTo(100, -1);
    });
  });

  test.describe('矮的視窗', () => {
    test.use({ viewport: { width: 1280, height: 600 } });

    test('底部面板拖到最低，Console 仍留得住幾行訊息與輸入列，整頁也不會出現捲軸', async ({ page }) => {
      const nextPage = new NextPage(page);
      const panel = page.getByRole('region', { name: 'Panel' });

      await nextPage.goto();
      await expect(nextPage.fileTreeItem('main.js')).toBeVisible();
      await page.getByRole('tab', { name: 'Console' }).click();

      // 面板預設高 180px，拖到接近視窗底部
      await nextPage.dragPanelDivider(170);

      await expect(page.getByRole('textbox', { name: 'Console command' })).toBeInViewport({ ratio: 1 });

      const output = await page.getByRole('log', { name: 'Console output' }).boundingBox();

      // 至少留得下一行訊息
      expect(output?.height ?? 0).toBeGreaterThanOrEqual(20);

      const overflowY = await page.evaluate(
        () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
      );

      expect(overflowY).toBe(0);

      // 往回拖立刻跟著游標變高，不會空轉
      const lowest = await panel.boundingBox();

      await nextPage.dragPanelDivider(-40);

      const raised = await panel.boundingBox();

      expect((raised?.height ?? 0) - (lowest?.height ?? 0)).toBeCloseTo(40, -1);
    });
  });

  test.describe('很矮的視窗', () => {
    test.use({ viewport: { width: 1280, height: 480 } });

    test('底部面板拉到最高時，預覽頁跟著縮小，底部不會被面板蓋住', async ({ page }) => {
      const nextPage = new NextPage(page);

      await nextPage.goto();
      await nextPage.waitForPreview();
      await nextPage.dragPanelDivider(-400);

      const [area, frame] = await Promise.all([
        page.getByRole('region', { name: 'Preview' }).boundingBox(),
        nextPage.previewFrame.boundingBox(),
      ]);

      // 比瀏覽器給 iframe 的預設高度（150px）還矮，才測得到縮小
      expect(area?.height ?? 0).toBeLessThan(150);
      expect(frame?.height).toBeCloseTo(area?.height ?? 0, 0);
    });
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

  test('分頁超出寬度時，捲動指示條疊在分頁上，拖動它可以捲動分頁列', async ({ page }) => {
    const nextPage = new NextPage(page);
    const scroller = page.getByTestId('horizontal-scroller');
    const thumb = page.getByTestId('scroll-thumb');
    const tablist = page.getByRole('tablist', { name: 'Open files' });

    await nextPage.goto();

    for (const name of ['package.json', 'index.html', 'main.js', 'counter.js', 'style.css']) {
      await nextPage.openFile(name);
    }

    // 把編輯器縮窄，讓分頁放不下
    await nextPage.dragDivider(1, -250);
    await tablist.hover();
    await expect(thumb).toBeVisible();

    const [scrollerBox, tablistBox, thumbBox] = await Promise.all([
      scroller.boundingBox(),
      tablist.boundingBox(),
      thumb.boundingBox(),
    ]);

    if (!scrollerBox || !tablistBox || !thumbBox) throw new Error('量不到分頁列的位置');

    // 原生捲軸不佔高度：分頁列與捲動容器等高；指示條落在分頁列的範圍內
    expect(tablistBox.height).toBe(scrollerBox.height);
    expect(thumbBox.y + thumbBox.height).toBeLessThanOrEqual(tablistBox.y + tablistBox.height);
    expect(thumbBox.y).toBeGreaterThan(tablistBox.y);

    // 最後開啟的分頁在最右邊，所以一開始已經捲到底；往左拖回開頭
    const before = await scroller.evaluate(element => element.scrollLeft);

    expect(before).toBeGreaterThan(0);

    await page.mouse.move(thumbBox.x + thumbBox.width / 2, thumbBox.y + thumbBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(scrollerBox.x, thumbBox.y, { steps: 10 });
    await page.mouse.up();

    await expect.poll(() => scroller.evaluate(element => element.scrollLeft)).toBe(0);
    await expect(page.getByRole('tab', { name: 'package.json' })).toBeInViewport();
  });
});
