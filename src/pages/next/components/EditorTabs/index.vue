<script setup lang="ts">
import { computed, onMounted, useTemplateRef, watch } from 'vue';
import { HorizontalScroll } from '@/components/common';
import { useProjectStore } from '@/store';
import { getFileIcon } from '@/utils/file-icon';
import { getBaseName, getDirName } from '@/utils/project-path';

defineOptions({ name: 'EditorTabs' });

const projectStore = useProjectStore();
const tablistRef = useTemplateRef('tablistRef');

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

/** 分頁多到超出寬度時，作用中的那一個可能在看不到的地方（例如從檔案樹開啟排在後面的檔案） */
function revealActiveTab() {
  const activeTab = tablistRef.value?.querySelector('[role="tab"][aria-selected="true"]');

  // nearest：已經看得到就不動，否則只捲到剛好露出來
  activeTab?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

watch(() => projectStore.activePath, revealActiveTab, { flush: 'post' });

onMounted(revealActiveTab);
</script>

<template>
  <horizontal-scroll class="border-divider h-10 shrink-0 border-b-2 bg-black">
    <div
      ref="tablistRef"
      role="tablist"
      aria-label="Open files"
      class="flex h-full"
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
  </horizontal-scroll>
</template>
