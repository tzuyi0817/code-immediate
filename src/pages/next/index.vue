<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, useTemplateRef, watch } from 'vue';
import { ConsoleView, Drag } from '@/components/common';
import { useFlagStore, useProjectStore } from '@/store';
import { createPreviewBridgeScript, PREVIEW_COMMAND, PREVIEW_PORT } from '@/utils/preview-bridge';
import BottomPanel from './components/BottomPanel/index.vue';
import EditorTabs from './components/EditorTabs/index.vue';
import FileTree from './components/FileTree/index.vue';
import GithubLoginPrototype from './components/GithubLoginPrototype/index.vue';
import ProjectEditor from './components/ProjectEditor/index.vue';
import TemplateMenu from './components/TemplateMenu/index.vue';
import { HEIGHT_UNIT, PANEL_LIMIT, usePanelHeight } from './hooks/use-panel-height';
import { usePreviewConsole } from './hooks/use-preview-console';
import { usePreviewRecovery } from './hooks/use-preview-recovery';
import { useProjectDraft } from './hooks/use-project-draft';
import { useProjectSync } from './hooks/use-project-sync';
import { LOCKFILE_PATH, useWebContainer, type WebContainerStatus } from './hooks/use-web-container';
import { isWebContainerSupported } from './hooks/use-web-container/support';
import {
  createTemplateEntries,
  DEFAULT_PROJECT_TEMPLATE,
  findUnchangedTemplate,
  type ProjectTemplate,
} from './template';

const STATUS_LABELS: Record<WebContainerStatus, string> = {
  idle: 'Waiting to start…',
  booting: 'Booting WebContainer…',
  mounting: 'Writing project files…',
  starting: 'Installing dependencies and starting dev server…',
  ready: 'Ready',
  stopped: 'Dev server stopped',
  error: 'Failed to start',
};
/** 狀態底下的補充說明：這兩個狀態的進度與下一步都在終端機裡 */
const STATUS_HINTS: Partial<Record<WebContainerStatus, string>> = {
  starting: 'Follow the progress in the terminal below.',
  stopped: 'Start it again from the terminal below to bring the preview back.',
};
/**
 * 每次開機後替使用者打進終端機的指令；跑在 shell 裡，可以用 Ctrl+C 中斷再自己重跑。
 * 預覽用平台自己的指令啟動，不經過 `scripts.dev`：使用者改了 scripts 也不影響預覽。
 */
const STARTUP_COMMAND = `pnpm install && ${PREVIEW_COMMAND}`;
/** Console 的指令在預覽頁裡執行，沒有預覽時不能輸入 */
const COMMAND_DISABLED_REASON = 'Preview is not running';
const WIDTH_UNIT = 'vw';
/** 每一欄至少保留的寬度（vw） */
const MIN_COLUMN_WIDTH = 10;
/** 檔案樹右側的分隔線：兩邊此消彼長，總寬不變，所以只需要擋下限 */
const TREE_LIMIT = { min: MIN_COLUMN_WIDTH, max: 100 };
const PANEL_TABS = [
  { id: 'terminal', label: 'Terminal' },
  { id: 'console', label: 'Console' },
] as const;

/** xterm 不小，而且只有支援 WebContainer 的瀏覽器用得到，所以另外載入，不擋頁面的第一個畫面 */
const TerminalView = defineAsyncComponent(() => import('./components/TerminalView/index.vue'));

const isSupported = isWebContainerSupported();
const projectStore = useProjectStore();
const flagStore = useFlagStore();
/** 檔案樹與編輯器的寬度；預覽佔剩下的空間，所以不另外記 */
const treeWidth = ref(`18${WIDTH_UNIT}`);
const editorWidth = ref(`41${WIDTH_UNIT}`);
/** 底部面板的高度；編輯器與預覽佔上方剩下的空間 */
const panelHeight = usePanelHeight();
const activePanelTab = ref<(typeof PANEL_TABS)[number]['id']>('terminal');
const { status, previewUrl, error, lockfile, fileSystem, webContainer, start, restart } = useWebContainer({
  files: () => takeSnapshot(),
  previewPort: PREVIEW_PORT,
  // Console 橋接由 WebContainer 注入預覽頁，不寫進專案，也不依賴 server 的啟動方式
  previewScript: createPreviewBridgeScript(location.origin),
});
const { status: draftStatus, restore: restoreDraft } = useProjectDraft();
const previewFrameRef = useTemplateRef<HTMLIFrameElement>('previewFrame');
const {
  reload: reloadPreviewPage,
  markCrashed,
  markLoaded,
  recoverAfterWrite,
} = usePreviewRecovery({ frame: previewFrameRef, previewUrl });
const { error: syncError, takeSnapshot, adoptFile } = useProjectSync({ fileSystem, onWritten: recoverAfterWrite });
const consoleViewRef = useTemplateRef('consoleView');
const {
  messages: consoleMessages,
  sendCommand,
  clear: clearConsole,
} = usePreviewConsole({
  frame: previewFrameRef,
  previewUrl,
  onCrash: markCrashed,
  onLoad: markLoaded,
  onStale: reloadPreviewPage,
});
/** 草稿還原完、專案內容確定之後才能切換樣板，否則還原會把剛選的樣板蓋掉 */
const isProjectReady = ref(false);

/** 專案與哪一份樣板原樣相同；lockfile 是安裝產生的，不算使用者的變更 */
const unchangedTemplate = computed(() => findUnchangedTemplate(projectStore.entries, [LOCKFILE_PATH]));

/** 雲端存檔接上之前，「未存檔的變更」指的是與樣板原樣不同 */
const isDirty = computed(() => projectStore.files.length > 0 && unchangedTemplate.value === null);

/** 預覽佔檔案樹與編輯器剩下的寬度；傳給預覽左側的分隔線當 drag-b，編輯器與預覽才都受每欄下限約束 */
const previewWidth = computed(() => {
  const usedWidth = [treeWidth.value, editorWidth.value].reduce((sum, width) => {
    return sum + Number(width.slice(0, -WIDTH_UNIT.length));
  }, 0);

  return `${100 - usedWidth}${WIDTH_UNIT}`;
});

function closeInitLoading() {
  const loadingBox = document.querySelector('#init-loading');

  if (!(loadingBox instanceof HTMLElement)) return;

  loadingBox.style.display = 'none';
}

/** 以樣板取代整個專案；依賴跟著換了，所以重新開機安裝，而不是只同步檔案 */
function replaceProject(template: ProjectTemplate) {
  projectStore.setProject(createTemplateEntries(template));
  clearConsole();

  if (isSupported) restart();
}

watch(lockfile, content => {
  if (content !== null) {
    adoptFile(LOCKFILE_PATH, content);
  }
});

// 分頁藏起來的期間捲不動，切回來時補捲到最新的訊息
watch(activePanelTab, tab => {
  if (tab === 'console') {
    consoleViewRef.value?.scrollToBottom();
  }
});

onMounted(async () => {
  closeInitLoading();

  if ((await restoreDraft()) === 'cancelled') return;

  if (projectStore.files.length === 0) {
    projectStore.setProject(createTemplateEntries(DEFAULT_PROJECT_TEMPLATE));
  }

  isProjectReady.value = true;

  if (isSupported) start();
});
</script>

<template>
  <main
    class="flex h-screen flex-col bg-black text-white"
    :data-lockfile="lockfile ? 'written' : 'pending'"
    :data-draft="draftStatus"
  >
    <h1 class="sr-only">Code Immediate Next</h1>

    <github-login-prototype />

    <template-menu
      :current="unchangedTemplate"
      :is-dirty="isDirty"
      :disabled="!isProjectReady"
      @select="replaceProject"
    />

    <div class="flex min-h-0 flex-1">
      <file-tree
        class="shrink-0"
        :style="{ width: treeWidth }"
        :disabled="!isProjectReady"
      />

      <drag
        v-model:drag-a="treeWidth"
        v-model:drag-b="editorWidth"
        class="shrink-0"
        direction="x"
        thin
        :unit="WIDTH_UNIT"
        :limit="TREE_LIMIT"
      />

      <div class="flex min-w-0 flex-1 flex-col">
        <div class="flex min-h-0 flex-1">
          <section
            aria-label="Editor"
            class="flex min-w-0 shrink-0 flex-col"
            :style="{ width: editorWidth }"
          >
            <editor-tabs />
            <project-editor class="min-h-0 flex-1" />
          </section>

          <drag
            v-model:drag-a="editorWidth"
            :drag-b="previewWidth"
            class="shrink-0"
            direction="x"
            thin
            :unit="WIDTH_UNIT"
            :limit="TREE_LIMIT"
          />

          <section
            aria-label="Preview"
            class="flex min-w-0 flex-1 flex-col"
          >
            <p
              v-if="syncError"
              role="alert"
              class="shrink-0 bg-red-900 px-3 py-1 text-sm wrap-break-word"
            >
              Some file changes are not syncing: {{ syncError?.message }}
            </p>

            <div
              v-if="!isSupported"
              role="alert"
              class="m-auto max-w-md p-6 text-center"
            >
              <p class="text-lg font-bold">This browser cannot run the preview.</p>
              <p class="mt-2 text-sm text-gray-400">
                The preview runs on WebContainer, which needs a cross-origin isolated page. Please open this page in a
                recent version of Chrome or Edge.
              </p>
            </div>

            <div
              v-else-if="status === 'error'"
              role="alert"
              class="m-auto max-w-md p-6 text-center"
            >
              <p class="text-lg font-bold">{{ STATUS_LABELS.error }}</p>
              <p class="mt-2 text-sm wrap-break-word text-gray-400">{{ error?.message }}</p>
              <button
                type="button"
                class="mt-4 rounded bg-white px-4 py-1 text-black"
                @click="start"
              >
                Retry
              </button>
            </div>

            <iframe
              v-else-if="previewUrl"
              ref="previewFrame"
              :src="previewUrl"
              title="Preview"
              data-testid="preview-frame"
              allow="cross-origin-isolated"
              :class="['min-h-0 w-full flex-1 border-0 bg-white', { 'pointer-events-none': flagStore.isStartDrag }]"
            ></iframe>

            <div
              v-else
              role="status"
              class="m-auto max-w-md p-6 text-center"
            >
              <p
                class="text-lg font-bold"
                data-testid="boot-status"
              >
                {{ STATUS_LABELS[status] }}
              </p>
              <p
                v-if="STATUS_HINTS[status]"
                class="mt-2 text-sm text-gray-400"
              >
                {{ STATUS_HINTS[status] }}
              </p>
            </div>
          </section>
        </div>

        <template v-if="isSupported">
          <drag
            v-model:drag-b="panelHeight"
            class="shrink-0"
            direction="y"
            thin
            :unit="HEIGHT_UNIT"
            :limit="PANEL_LIMIT"
          />

          <bottom-panel
            v-model:active="activePanelTab"
            class="shrink-0"
            :style="{ height: panelHeight }"
            :tabs="PANEL_TABS"
          >
            <template #terminal>
              <terminal-view
                :container="webContainer"
                :startup-command="STARTUP_COMMAND"
              />
            </template>

            <template #console>
              <div class="flex h-full flex-col">
                <div class="flex shrink-0 justify-end px-2 py-1">
                  <button
                    type="button"
                    class="btn btn-base h-5"
                    @click="clearConsole"
                  >
                    Clear
                  </button>
                </div>

                <console-view
                  ref="consoleView"
                  class="flex-1"
                  :messages="consoleMessages"
                  :disabled-reason="previewUrl ? undefined : COMMAND_DISABLED_REASON"
                  @command="sendCommand"
                />
              </div>
            </template>
          </bottom-panel>
        </template>
      </div>
    </div>
  </main>
</template>
