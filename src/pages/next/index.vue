<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import { useProjectStore } from '@/store';
import EditorTabs from './components/EditorTabs/index.vue';
import FileTree from './components/FileTree/index.vue';
import GithubLoginPrototype from './components/GithubLoginPrototype/index.vue';
import ProjectEditor from './components/ProjectEditor/index.vue';
import { useProjectDraft } from './hooks/use-project-draft';
import { useProjectSync } from './hooks/use-project-sync';
import { LOCKFILE_PATH, useWebContainer, type WebContainerStatus } from './hooks/use-web-container';
import { isWebContainerSupported } from './hooks/use-web-container/support';
import { createTemplateEntries, DEFAULT_PROJECT_TEMPLATE } from './template';

const STATUS_LABELS: Record<WebContainerStatus, string> = {
  idle: 'Waiting to start…',
  booting: 'Booting WebContainer…',
  mounting: 'Writing project files…',
  installing: 'Installing dependencies…',
  starting: 'Starting dev server…',
  ready: 'Ready',
  error: 'Failed to start',
};
const ESCAPE = String.fromCodePoint(27);
/** 終端機控制序列（顏色、游標移動）；原型只顯示純文字進度，正式的終端機在第三期 */
const ANSI_PATTERN = new RegExp(String.raw`${ESCAPE}\[[\d;?]*[a-z]`, 'gi');

const isSupported = isWebContainerSupported();
const projectStore = useProjectStore();
const { status, previewUrl, error, output, lockfile, fileSystem, start } = useWebContainer({
  files: () => takeSnapshot(),
});
const { takeSnapshot, adoptFile } = useProjectSync({ fileSystem });
const { status: draftStatus, restore: restoreDraft } = useProjectDraft();

const latestOutput = computed(() => {
  const lines = output.value.map(chunk => chunk.replaceAll(ANSI_PATTERN, '').trim());

  return lines.findLast(Boolean) ?? '';
});

function closeInitLoading() {
  const loadingBox = document.querySelector('#init-loading');

  if (!(loadingBox instanceof HTMLElement)) return;

  loadingBox.style.display = 'none';
}

watch(lockfile, content => {
  if (content !== null) {
    adoptFile(LOCKFILE_PATH, content);
  }
});

onMounted(async () => {
  closeInitLoading();

  if ((await restoreDraft()) === 'cancelled') return;

  if (projectStore.files.length === 0) {
    projectStore.setProject(createTemplateEntries(DEFAULT_PROJECT_TEMPLATE));
  }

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

    <div class="flex min-h-0 flex-1">
      <file-tree class="w-60 shrink-0" />

      <section
        aria-label="Editor"
        class="border-divider flex min-w-0 flex-1 flex-col border-r-2"
      >
        <editor-tabs />
        <project-editor class="min-h-0 flex-1" />
      </section>

      <section
        aria-label="Preview"
        class="flex min-w-0 flex-1 flex-col"
      >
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
          :src="previewUrl"
          title="Preview"
          data-testid="preview-frame"
          allow="cross-origin-isolated"
          class="w-full flex-1 border-0 bg-white"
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
          <p class="mt-2 h-5 truncate font-mono text-sm text-gray-400">{{ latestOutput }}</p>
        </div>
      </section>
    </div>
  </main>
</template>
