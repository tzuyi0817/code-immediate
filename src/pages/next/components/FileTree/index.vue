<script setup lang="ts">
import { computed, ref } from 'vue';
import { useProjectStore } from '@/store';
import { sleep } from '@/utils/common';
import { buildProjectTree } from '@/utils/project-tree';
import FileTreeInput from './FileTreeInput.vue';
import FileTreeNode from './FileTreeNode.vue';
import type { ProjectEntryError } from '@/types/project';

type Mode = 'new-file' | 'new-folder';

defineOptions({ name: 'FileTree' });

const projectStore = useProjectStore();
const mode = ref<Mode | null>(null);
const error = ref<ProjectEntryError | null>(null);
let modeSeq = 0;

const tree = computed(() => buildProjectTree({ files: projectStore.files, folders: projectStore.folders }));

async function setMode(nextMode: Mode | null) {
  const seq = ++modeSeq;

  await sleep(150);

  if (seq !== modeSeq) return;

  mode.value = nextMode;
  error.value = null;
}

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
    class="border-divider bg-panel flex flex-col overflow-hidden border-r-2 text-gray-300 select-none"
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
          @click="setMode('new-file')"
        >
          <font-awesome-icon icon="fa-solid fa-file-circle-plus" />
        </button>

        <button
          type="button"
          class="btn-icon btn-icon-accent size-6 text-[13px]"
          aria-label="New folder"
          title="New folder"
          @click="setMode('new-folder')"
        >
          <font-awesome-icon icon="fa-solid fa-folder-plus" />
        </button>
      </div>
    </div>

    <file-tree-input
      v-if="mode"
      class="mt-1"
      :label="mode === 'new-file' ? 'New file name' : 'New folder name'"
      :error
      @submit="onCreate"
      @cancel="setMode(null)"
    />

    <ul
      role="tree"
      aria-label="Project files"
      class="min-h-0 flex-1 scrollbar-thin overflow-y-auto pt-1 pb-2 empty:hidden"
    >
      <file-tree-node
        v-for="node in tree"
        :key="node.path"
        :node
      />
    </ul>

    <p
      v-if="tree.length === 0 && !mode"
      class="px-3 py-4 text-xs leading-normal text-gray-500"
    >
      No files yet. Create one to get started.
    </p>
  </nav>
</template>
