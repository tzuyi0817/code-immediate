<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue';
import { useProjectStore } from '@/store';
import { useProjectEditor } from '../../hooks/use-project-editor';

defineOptions({ name: 'ProjectEditor' });

const projectStore = useProjectStore();
const { mount } = useProjectEditor();

const editorRef = useTemplateRef('editor');

onMounted(() => {
  if (editorRef.value) {
    mount(editorRef.value);
  }
});
</script>

<template>
  <div class="bg-editor relative">
    <div
      ref="editor"
      aria-label="Code editor"
      class="size-full"
    ></div>

    <p
      v-if="projectStore.activePath === null"
      class="bg-editor absolute inset-0 grid place-items-center text-sm text-gray-500"
    >
      Select a file to start editing.
    </p>
  </div>
</template>
