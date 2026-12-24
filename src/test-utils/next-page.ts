import userEvent from '@testing-library/user-event';
import { fireEvent, screen, within } from '@testing-library/vue';
import { WebContainer } from '@webcontainer/api';
import { resetWebContainer } from '@/pages/next/hooks/use-web-container/boot';
import NextPage from '@/pages/next/index.vue';
import { useProjectStore } from '@/store';
import { createPreviewBridgeMessage } from '@/test-utils/mocks/preview-bridge';
import {
  createFakeWebContainer,
  FAKE_PREVIEW_URL,
  RUNNING_PROCESS,
  type FakeProcessOptions,
} from '@/test-utils/mocks/web-container';
import { FakeTerminal } from '@/test-utils/mocks/xterm';
import { renderComponent } from '@/test-utils/render';
import { PREVIEW_COMMAND } from '@/utils/preview-bridge';

/*
 * /next 頁面測試共用的操作。使用的測試檔要自己 mock 下列模組（vi.mock 只在測試檔裡生效）：
 * `@webcontainer/api`、`@xterm/xterm`、`@xterm/addon-fit`、`@/utils/project-draft`，寫法見 src/pages/next/index.test.ts。
 */

interface SetupOptions {
  /** 文件是否處於 cross-origin isolation（jsdom 預設沒有這個全域） */
  isolated?: boolean;
  processes?: Record<string, FakeProcessOptions>;
}

export type Emit = (event: string, ...args: unknown[]) => void;

export const STARTING = 'Installing dependencies and starting dev server…';
export const STARTUP_INPUT = `pnpm install && ${PREVIEW_COMMAND}\r`;

type FakeWebContainer = ReturnType<typeof createFakeWebContainer>;

/**
 * setupNextPage 的回傳值；明確寫出型別，宣告檔才不必引用 testing-library 內部的型別。
 * `container` 是渲染結果的 DOM 元素（後展開的蓋掉前面的），假的 WebContainer 改由 `webContainer` 取得。
 */
type NextPageContext = Omit<FakeWebContainer, 'container'> &
  ReturnType<typeof renderComponent> & {
    webContainer: FakeWebContainer['container'];
    user: ReturnType<typeof userEvent.setup>;
  };

/** 以假的 WebContainer 渲染 /next 頁面 */
export function setupNextPage({ isolated = true, processes }: SetupOptions = {}): NextPageContext {
  const fake = createFakeWebContainer({ jsh: RUNNING_PROCESS, ...processes });

  vi.stubGlobal('crossOriginIsolated', isolated);
  vi.mocked(WebContainer.boot).mockResolvedValue(fake.container as unknown as WebContainer);

  return { ...fake, ...renderComponent(NextPage), webContainer: fake.container, user: userEvent.setup() };
}

/** 每個測試結束後還原頁面用到的全域狀態 */
export function resetNextPage() {
  useProjectStore().setProject({ files: [], folders: [] });
  resetWebContainer();
  FakeTerminal.reset();
  // 不用 unstubAllGlobals：它會連 vitest.setup 的 ResizeObserver 一起還原，Monaco 的自動排版需要它
  vi.stubGlobal('crossOriginIsolated', false);
  vi.clearAllMocks();
}

/** 等開機走到啟動 dev server，再模擬它就緒 */
export async function serverReady(emit: Emit) {
  await screen.findByText(STARTING);
  emit('server-ready', 5173, FAKE_PREVIEW_URL);
}

/** dev server 就緒後，lockfile 才讀回來成為專案的檔案 */
export async function finishStartup(emit: Emit) {
  await serverReady(emit);

  return screen.findByRole('treeitem', { name: 'pnpm-lock.yaml' });
}

/** Monaco 自己也會放 role="alert" 的播報元素，預覽區的訊息要限定在這個區域內找 */
export function getPreview() {
  return screen.getByRole('region', { name: 'Preview' });
}

/** 把分隔線拖曳指定的距離後放開；useDrag 以滑鼠位移佔視窗寬高的比例換算 */
export async function dragHandle(handle: HTMLElement, movement: { movementX?: number; movementY?: number }) {
  await fireEvent.mouseDown(handle);
  await fireEvent.mouseMove(document, movement);
  await fireEvent.mouseUp(document);
}

export function getPanel() {
  return screen.getByRole('region', { name: 'Panel' });
}

export function getPanelHeight() {
  return Number(getPanel().style.height.replace('vh', ''));
}

/** 把面板上緣的分隔線垂直拖曳指定的距離後放開；它排在兩條欄寬分隔線之後 */
export async function dragPanelHandle(movementY: number) {
  const handle = screen.getAllByTitle('drag').at(-1);

  if (!handle) throw new Error('找不到分隔線');

  await dragHandle(handle, { movementY });
}

/** dev server 就緒後取得預覽 iframe 的視窗；橋接訊息要來自它才算數 */
export async function getPreviewWindow(emit: Emit) {
  await serverReady(emit);

  const frame = await screen.findByTestId<HTMLIFrameElement>('preview-frame');

  if (!frame.contentWindow) throw new Error('預覽的 iframe 沒有 contentWindow');

  return frame.contentWindow;
}

/** 模擬預覽頁的橋接腳本傳回一則訊息 */
export function receiveFromPreview(
  source: MessageEventSource,
  type: string,
  message: string,
  origin = FAKE_PREVIEW_URL,
) {
  dispatchEvent(new MessageEvent('message', { data: createPreviewBridgeMessage(type, message), origin, source }));
}

/** 切到 Console 分頁，回傳它的內容區 */
export async function openConsole(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(getPanel()).getByRole('tab', { name: 'Console' }));

  return within(getPanel()).getByRole('tabpanel', { name: 'Console' });
}

export function getWidth(element: HTMLElement) {
  return Number(element.style.width.replace('vw', ''));
}
