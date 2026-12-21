import { createApp, shallowRef } from 'vue';
import {
  createFakeProcess,
  createFakeWebContainer,
  RUNNING_PROCESS,
  type FakeProcessOptions,
} from '@/test-utils/mocks/web-container';
import { FakeTerminal } from '@/test-utils/mocks/xterm';
import { useTerminal } from '.';
import type { WebContainer } from '@webcontainer/api';

vi.mock('@xterm/xterm', async () => ({ Terminal: (await import('@/test-utils/mocks/xterm')).FakeTerminal }));
vi.mock('@xterm/addon-fit', async () => ({ FitAddon: (await import('@/test-utils/mocks/xterm')).FakeFitAddon }));

function createContainer(shell: FakeProcessOptions = RUNNING_PROCESS) {
  return createFakeWebContainer({ jsh: shell });
}

function setup({ mounted = true, startupCommand = undefined as string | undefined } = {}) {
  const container = shallowRef<WebContainer | null>(null);
  let composable: ReturnType<typeof useTerminal> | undefined;

  const app = createApp({
    setup() {
      composable = useTerminal({ container, startupCommand });

      return () => null;
    },
  });

  app.mount(document.createElement('div'));

  if (!composable) throw new Error('useTerminal 尚未初始化');
  if (mounted) composable.mount(document.createElement('div'));

  function connect(fake = createContainer()) {
    container.value = fake.container as unknown as WebContainer;

    return fake;
  }

  return { ...composable, app, container, connect, terminal: FakeTerminal.latest };
}

describe('useTerminal', () => {
  afterEach(() => {
    FakeTerminal.reset();
  });

  it('WebContainer 就緒後，以終端機目前的大小啟動 shell', async () => {
    const { connect } = setup();
    const { container } = connect();

    await vi.waitFor(() => {
      expect(container.spawn).toHaveBeenCalledExactlyOnceWith('jsh', [], { terminal: { cols: 80, rows: 24 } });
    });
  });

  it('終端機還沒掛到畫面上時不啟動 shell，掛上後才啟動', async () => {
    const { connect, mount } = setup({ mounted: false });
    const { container } = connect();

    await Promise.resolve();
    expect(container.spawn).not.toHaveBeenCalled();

    mount(document.createElement('div'));

    await vi.waitFor(() => expect(container.spawn).toHaveBeenCalledTimes(1));
  });

  it('把 shell 的輸出顯示在終端機', async () => {
    const { connect, terminal } = setup();

    connect(createContainer({ ...RUNNING_PROCESS, chunks: ['~/project\n', '❯ '] }));

    await vi.waitFor(() => expect(terminal.written).toEqual(['~/project\n', '❯ ']));
  });

  it('把使用者的輸入送進 shell', async () => {
    const { connect, terminal } = setup();
    const { processes } = connect();

    await vi.waitFor(() => expect(processes).toHaveLength(1));
    terminal.type('ls\r');

    await vi.waitFor(() => expect(processes[0].written).toEqual(['ls\r']));
  });

  it('終端機大小改變時，同步調整 shell 的大小', async () => {
    const { connect, terminal } = setup();
    const { processes } = connect();

    await vi.waitFor(() => expect(processes).toHaveLength(1));
    terminal.resizeTo(120, 30);

    expect(processes[0].resize).toHaveBeenLastCalledWith({ cols: 120, rows: 30 });
  });

  it('shell 結束後（例如輸入 exit）自動再開一個', async () => {
    const { connect } = setup();
    const fake = createContainer();

    fake.container.spawn.mockResolvedValueOnce(createFakeProcess({ exit: 0 }));
    connect(fake);

    await vi.waitFor(() => expect(fake.container.spawn).toHaveBeenCalledTimes(2));
  });

  it('WebContainer 重新開機時，結束舊的 shell、清空畫面並接上新的', async () => {
    const { connect, terminal } = setup();
    const first = connect(createContainer({ ...RUNNING_PROCESS, chunks: ['old output'] }));

    await vi.waitFor(() => expect(terminal.written).toEqual(['old output']));

    const second = connect(createContainer({ ...RUNNING_PROCESS, chunks: ['new output'] }));

    await vi.waitFor(() => expect(terminal.written).toEqual(['new output']));
    expect(first.processes[0].kill).toHaveBeenCalledTimes(1);
    expect(second.container.spawn).toHaveBeenCalledTimes(1);
  });

  it('WebContainer 關閉後，輸入不再送往已結束的 shell', async () => {
    const { connect, container, terminal } = setup();
    const { processes } = connect();

    await vi.waitFor(() => expect(processes).toHaveLength(1));
    container.value = null;
    await Promise.resolve();
    terminal.type('ls\r');

    expect(processes[0].kill).toHaveBeenCalledTimes(1);
    expect(processes[0].written).toEqual([]);
  });

  it('shell 啟動失敗時，在終端機顯示原因', async () => {
    const { connect, terminal } = setup();
    const fake = createFakeWebContainer();

    fake.container.spawn.mockRejectedValue(new Error('spawn failed'));
    connect(fake);

    await vi.waitFor(() => expect(terminal.written.join('')).toContain('spawn failed'));
  });

  describe('startupCommand', () => {
    const COMMAND = 'pnpm install && pnpm dev';

    it('shell 啟動後替使用者輸入指令並按下 Enter', async () => {
      const { connect } = setup({ startupCommand: COMMAND });
      const { processes } = connect();

      await vi.waitFor(() => expect(processes[0]?.written).toEqual([`${COMMAND}\r`]));
    });

    it('終端機掛到畫面上、shell 真的啟動之後才輸入', async () => {
      const { connect, mount } = setup({ mounted: false, startupCommand: COMMAND });
      const { processes } = connect();

      await Promise.resolve();
      expect(processes).toHaveLength(0);

      mount(document.createElement('div'));

      await vi.waitFor(() => expect(processes[0]?.written).toEqual([`${COMMAND}\r`]));
    });

    it('使用者把 shell 關掉重開時不再執行', async () => {
      const { connect } = setup({ startupCommand: COMMAND });
      const fake = createContainer();

      fake.container.spawn.mockResolvedValueOnce(createFakeProcess({ exit: 0 }));
      connect(fake);

      await vi.waitFor(() => expect(fake.container.spawn).toHaveBeenCalledTimes(2));
      await Promise.resolve();

      expect(fake.processes[0]?.written).toEqual([]);
    });

    it('WebContainer 重新開機後，在新的 shell 再執行一次', async () => {
      const { connect } = setup({ startupCommand: COMMAND });
      const first = connect();

      await vi.waitFor(() => expect(first.processes[0]?.written).toEqual([`${COMMAND}\r`]));

      const second = connect();

      await vi.waitFor(() => expect(second.processes[0]?.written).toEqual([`${COMMAND}\r`]));
    });

    it('沒有指定時不輸入任何東西', async () => {
      const { connect } = setup();
      const { processes } = connect();

      await vi.waitFor(() => expect(processes).toHaveLength(1));
      await Promise.resolve();

      expect(processes[0]?.written).toEqual([]);
    });
  });

  it('元件卸載時結束 shell 並釋放終端機', async () => {
    const { connect, app, terminal } = setup();
    const { processes } = connect();

    await vi.waitFor(() => expect(processes).toHaveLength(1));
    app.unmount();

    expect(processes[0].kill).toHaveBeenCalledTimes(1);
    expect(terminal.dispose).toHaveBeenCalledTimes(1);
  });
});
