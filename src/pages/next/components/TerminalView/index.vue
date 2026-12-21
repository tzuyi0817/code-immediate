<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue';
import { useTerminal } from '../../hooks/use-terminal';
import type { WebContainer } from '@webcontainer/api';
import '@xterm/xterm/css/xterm.css';

interface Props {
  /** 可以啟動行程的 WebContainer；還沒準備好時為 null，終端機先空著 */
  container: WebContainer | null;
  /** 每次 WebContainer 開機後，在 shell 裡自動執行一次的指令 */
  startupCommand?: string;
}

defineOptions({ name: 'TerminalView' });

const { container, startupCommand } = defineProps<Props>();
const screenRef = useTemplateRef('screenRef');
const { mount } = useTerminal({ container: () => container, startupCommand });

onMounted(() => {
  if (screenRef.value) mount(screenRef.value);
});
</script>

<template>
  <div class="size-full bg-black py-1 pl-3">
    <div
      ref="screenRef"
      role="group"
      aria-label="Terminal"
      class="size-full overflow-hidden"
    ></div>
  </div>
</template>
