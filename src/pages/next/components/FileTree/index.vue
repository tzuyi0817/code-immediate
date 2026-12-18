<script setup lang="ts">
import { computed, provide, ref } from 'vue';
import { useProjectStore } from '@/store';
import { buildProjectTree } from '@/utils/project-tree';
import { useEntryMode } from '../../hooks/use-entry-mode';
import FileTreeInput from './FileTreeInput.vue';
import FileTreeNode from './FileTreeNode.vue';
import { SELECTED_PATH_KEY } from './selection';

type Mode = 'new-file' | 'new-folder';

interface Props {
  /** 專案還沒就緒（例如正在還原草稿）時停用新增，避免建立的檔案被還原的內容蓋掉 */
  disabled?: boolean;
}

defineOptions({ name: 'FileTree' });

const { disabled = false } = defineProps<Props>();

const projectStore = useProjectStore();
const { mode, error, openKey, setMode, closeAfterPointer, keepOpen } = useEntryMode<Mode>();

const tree = computed(() => buildProjectTree(projectStore.entries));

provide(SELECTED_PATH_KEY, ref<string | null>(null));

function onCreate(path: string) {
  const isNewFile = mode.value === 'new-file';

  error.value = isNewFile ? projectStore.createFile(path) : projectStore.createFolder(path);

  if (error.value) return;

  if (isNewFile) {
    projectStore.setActivePath(path);
  }

  setMode(null);
}
</script>

<template>
  <nav
    aria-label="Files"
    class="bg-panel flex flex-col overflow-hidden text-gray-300 select-none"
  >
    <div
      class="border-divider flex h-10 shrink-0 items-center justify-between border-b-2 bg-black pr-2 pl-3 text-[11px] font-bold tracking-[0.12em] text-gray-400 uppercase"
    >
      <span>Files</span>

      <div class="flex gap-0.5">
        <button
          type="button"
          class="btn-icon btn-icon-accent size-6 text-[13px]"
          aria-label="New file"
          title="New file"
          :disabled
          @click="setMode('new-file')"
        >
          <font-awesome-icon icon="fa-solid fa-file-circle-plus" />
        </button>

        <button
          type="button"
          class="btn-icon btn-icon-accent size-6 text-[13px]"
          aria-label="New folder"
          title="New folder"
          :disabled
          @click="setMode('new-folder')"
        >
          <font-awesome-icon icon="fa-solid fa-folder-plus" />
        </button>
      </div>
    </div>

    <file-tree-input
      v-if="mode"
      :key="openKey"
      class="mt-1"
      :label="mode === 'new-file' ? 'New file name' : 'New folder name'"
      :error
      @submit="onCreate"
      @cancel="setMode(null)"
      @blur="closeAfterPointer"
      @focus="keepOpen"
    />

    <ul
      role="tree"
      aria-label="Project files"
      class="min-h-0 flex-1 overflow-y-auto pt-1 pb-2 empty:hidden"
    >
      <file-tree-node
        v-for="node in tree"
        :key="node.path"
        :node
      />
    </ul>

    <div
      v-if="tree.length === 0 && !mode && disabled"
      role="status"
      aria-label="Loading files"
      class="flex flex-1 items-center justify-center"
    >
      <font-awesome-icon
        icon="fa-solid fa-spinner"
        class="animate-spin text-2xl text-yellow-400"
      />
    </div>
    <p
      v-else-if="tree.length === 0 && !mode"
      class="px-3 py-4 text-xs leading-normal text-gray-500"
    >
      No files yet. Create one to get started.
    </p>
  </nav>
</template>
