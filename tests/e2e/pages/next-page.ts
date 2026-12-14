import type { FrameLocator, Locator, Page } from '@playwright/test';

/** WebContainer 開機、安裝套件、啟動 dev server 的時間上限 */
const BOOT_TIMEOUT = 150_000;

export class NextPage {
  readonly main: Locator;
  readonly previewFrame: Locator;
  /** 預覽 iframe 內的文件（與主站不同來源，只能透過 frameLocator 存取） */
  readonly preview: FrameLocator;

  constructor(private readonly page: Page) {
    this.main = page.locator('main');
    this.previewFrame = page.getByTestId('preview-frame');
    this.preview = page.frameLocator('[data-testid="preview-frame"]');
  }

  async goto() {
    await this.page.goto('/next');
  }

  /** 從檔案樹開啟檔案，並等編輯器顯示它 */
  async openFile(name: string) {
    await this.page.getByRole('navigation', { name: 'Files' }).getByRole('button', { name, exact: true }).click();
    await this.page.getByRole('tab', { name, selected: true }).waitFor();
  }

  /** 等到預覽 iframe 出現，代表 dev server 已就緒 */
  async waitForPreview() {
    await this.previewFrame.waitFor({ state: 'visible', timeout: BOOT_TIMEOUT });
  }

  async previewOrigin() {
    const src = await this.previewFrame.getAttribute('src');

    return new URL(src ?? '').origin;
  }

  isCrossOriginIsolated() {
    return this.page.evaluate(() => crossOriginIsolated);
  }
}
