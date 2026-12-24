import type { FrameLocator, Locator, Page } from '@playwright/test';

/** WebContainer 開機、安裝套件、啟動 dev server 的時間上限 */
const BOOT_TIMEOUT = 150_000;

export class NextPage {
  readonly main: Locator;
  /** 檔案樹 */
  readonly files: Locator;
  /** 編輯器顯示程式碼的區域 */
  readonly editorContent: Locator;
  readonly previewFrame: Locator;
  /** 預覽 iframe 內的文件（與主站不同來源，只能透過 frameLocator 存取） */
  readonly preview: FrameLocator;

  constructor(private readonly page: Page) {
    this.main = page.locator('main');
    this.files = page.getByRole('navigation', { name: 'Files' });
    this.editorContent = page.locator('.monaco-editor .view-lines');
    this.previewFrame = page.getByTestId('preview-frame');
    this.preview = page.frameLocator('[data-testid="preview-frame"]');
  }

  async goto() {
    await this.page.goto('/next');
  }

  /** 從檔案樹開啟檔案，並等編輯器顯示它 */
  async openFile(name: string) {
    await this.fileTreeItem(name).click();
    await this.page.getByRole('tab', { name, selected: true }).waitFor();
  }

  /** 檔案樹裡指定名稱的項目 */
  fileTreeItem(name: string) {
    return this.files.getByRole('button', { name, exact: true });
  }

  /** 在指定資料夾底下新增檔案；建立後編輯器會直接開啟它 */
  async createFile(folder: string, name: string) {
    await this.page.getByRole('button', { name: `New file in ${folder}` }).click();
    await this.page.getByRole('textbox', { name: 'New file name' }).fill(name);
    await this.page.keyboard.press('Enter');
    await this.page.getByRole('tab', { name, selected: true }).waitFor();
  }

  /** 以整段取代目前開啟檔案的內容（一次貼上，避開編輯器的自動補括號） */
  async replaceEditorContent(content: string) {
    await this.editorContent.click();
    await this.pressEditorShortcut('A');
    await this.page.keyboard.press('Backspace');
    await this.page.keyboard.insertText(content);
  }

  /**
   * 在編輯器按下「主要修飾鍵 + key」的快捷鍵。
   * 編輯器依瀏覽器回報的平台決定快捷鍵，而測試用的裝置設定檔會覆寫 user agent，
   * 所以不能用執行測試的機器來判斷（ControlOrMeta 在 macOS 上會送出編輯器不認得的 Meta）。
   */
  async pressEditorShortcut(key: string) {
    const isMac = await this.page.evaluate(() => navigator.userAgent.includes('Mac'));

    await this.page.keyboard.press(`${isMac ? 'Meta' : 'Control'}+${key}`);
  }

  /** 把分隔線（由左數起第幾條）水平拖曳指定的距離 */
  async dragDivider(index: number, deltaX: number) {
    await this.drag(this.page.getByTitle('drag').nth(index), { x: deltaX });
  }

  /** 把底部面板上緣的分隔線垂直拖曳指定的距離；往下為正，面板變矮 */
  async dragPanelDivider(deltaY: number) {
    // 排在檔案樹與編輯器右側的兩條之後
    await this.drag(this.page.getByTitle('drag').nth(2), { y: deltaY });
  }

  /** 樣板選單裡指定名稱的按鈕 */
  templateButton(name: string) {
    return this.page.getByRole('group', { name: 'Templates' }).getByRole('button', { name, exact: true });
  }

  /** 等到目前的專案內容已寫進瀏覽器的草稿暫存 */
  async waitForDraftSaved() {
    await this.page.locator('main[data-draft="saved"]').waitFor();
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

  /** 按住元素的中心，拖曳指定的距離後放開 */
  private async drag(target: Locator, { x: deltaX = 0, y: deltaY = 0 }: { x?: number; y?: number }) {
    const box = await target.boundingBox();

    if (!box) throw new Error('要拖曳的元素不在畫面上');

    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x + deltaX, y + deltaY, { steps: 10 });
    await this.page.mouse.up();
  }
}
