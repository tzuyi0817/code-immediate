<script setup lang="ts">
import { computed } from 'vue';
import { useProjectStore } from '@/store';
import { getFileIcon } from '@/utils/file-icon';
import { getBaseName, getDirName } from '@/utils/project-path';

defineOptions({ name: 'EditorTabs' });

const projectStore = useProjectStore();

const tabs = computed(() => {
  const names = projectStore.openPaths.map(getBaseName);

  return projectStore.openPaths.map((path, index) => {
    const name = names[index] ?? path;
    const isDuplicated = names.indexOf(name) !== names.lastIndexOf(name);

    return {
      path,
      name,
      /** 檔名相同的分頁附上所在資料夾，才分得出是哪一個 */
      hint: isDuplicated ? getDirName(path) : '',
      icon: getFileIcon(path),
      isActive: path === projectStore.activePath,
    };
  });
});
</script>

<template>
  <div
    role="tablist"
    aria-label="Open files"
    class="border-divider flex h-10 shrink-0 scrollbar-none overflow-x-auto border-b-2 bg-black"
  >
    <div
      v-for="tab in tabs"
      :key="tab.path"
      role="presentation"
      :class="[
        'group flex shrink-0 items-center gap-1 border-b-2 pr-1.5 text-[13px] transition-colors',
        tab.isActive
          ? 'border-primary bg-editor text-white'
          : 'border-transparent text-gray-400 hover:bg-white/6 hover:text-gray-200',
      ]"
    >
      <button
        type="button"
        role="tab"
        class="no-scale flex h-full items-center gap-1.5 pr-1 pl-3"
        :aria-selected="tab.isActive"
        :aria-label="tab.hint ? `${tab.name} ${tab.hint}` : tab.name"
        :title="tab.path"
        @click="projectStore.setActivePath(tab.path)"
      >
        <font-awesome-icon
          :icon="tab.icon.icon"
          :class="['text-[13px]', tab.icon.colorClass]"
        />

        <span>{{ tab.name }}</span>

        <span
          v-if="tab.hint"
          class="text-[11px] text-gray-500"
        >
          {{ tab.hint }}
        </span>
      </button>

      <button
        type="button"
        :class="[
          'btn-icon size-5 text-[11px] group-focus-within:opacity-100 group-hover:opacity-100',
          { 'opacity-0': !tab.isActive },
        ]"
        :aria-label="`Close ${tab.name}`"
        @click="projectStore.closeFile(tab.path)"
      >
        <font-awesome-icon icon="fa-solid fa-xmark" />
      </button>
    </div>
  </div>
</template>
