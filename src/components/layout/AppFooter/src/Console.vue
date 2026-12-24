<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { inject, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch, type Ref } from 'vue';
import { ConsoleView, Drag, showToast, type ConsoleMessage } from '@/components/common';
import { useCodeContentStore, useFlagStore } from '@/store';

interface Props {
  previewWidth: string;
}

const { previewWidth } = defineProps<Props>();
const isShowConsole = defineModel<boolean>('isShowConsole', { required: true });
const consoleCode = shallowRef<ConsoleMessage[]>([]);
const consoleViewRef = useTemplateRef('consoleView');
const consoleHeight = ref('30vh');
const iframeRef: Ref<HTMLIFrameElement> | undefined = inject('iframeRef');
const { codeId } = storeToRefs(useCodeContentStore());
const { isCreateProject } = storeToRefs(useFlagStore());

function implementJs(value: string) {
  iframeRef?.value?.contentWindow?.postMessage({ type: 'command', value }, '*');
}

function receiveMessage(event: MessageEvent) {
  const { data } = event;
  const { type, html } = data;

  if (type === undefined) return;
  if (type === 'error' || type === 'warn') {
    showToast({ message: data.message, type });
  }

  // echo 是使用者輸入的指令原文，不當成 HTML
  const message: ConsoleMessage = type === 'echo' ? { type, text: html } : { type, html };

  consoleCode.value = [...consoleCode.value, message];
}

function clearConsole() {
  consoleCode.value = [];
}

watch([isCreateProject, codeId], clearConsole);
watch(isShowConsole, () => consoleViewRef.value?.scrollToBottom());
onMounted(() => window.addEventListener('message', receiveMessage));
onBeforeUnmount(() => window.removeEventListener('message', receiveMessage));
</script>

<template>
  <div
    v-show="isShowConsole"
    class="console drag-height preview-width flex w-full flex-col"
  >
    <drag
      v-model:drag-b="consoleHeight"
      class="console-header"
      direction="y"
      unit="vh"
      :limit="{ min: 8, max: 80 }"
    >
      <p class="text-sm font-bold text-gray-400">Console</p>

      <div class="flex gap-1">
        <button
          class="btn btn-base h-5"
          @click="clearConsole"
        >
          Clear
        </button>
        <button
          class="btn btn-base h-5"
          @click="isShowConsole = false"
        >
          X
        </button>
      </div>
    </drag>

    <console-view
      ref="consoleView"
      class="min-h-0 flex-1"
      :messages="consoleCode"
      @command="implementJs"
    />
  </div>
</template>

<style lang="css">
.console {
  position: absolute;
  height: calc(60dvh - 88px);
  right: 0;
  bottom: 32px;
}

.console-header {
  height: 40px;
  flex-shrink: 0;
  border: 1px solid rgb(54 65 83 / 0.6);
  background-color: #000000;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
}

@media (min-width: 1024px) {
  .console.preview-width {
    width: calc(v-bind(previewWidth) - 18px);
  }

  .console.drag-height {
    height: v-bind(consoleHeight);
  }
}
</style>
