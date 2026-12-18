<script setup lang="ts">
import { computed, inject, nextTick, ref, useTemplateRef, watch } from 'vue';
import { useProjectStore } from '@/store';
import { getFileIcon } from '@/utils/file-icon';
import { getDirName, isInside, normalizePath } from '@/utils/project-path';
import { useEntryMode } from '../../hooks/use-entry-mode';
import FileTreeInput from './FileTreeInput.vue';
import { joinEntryPath } from './messages';
import { SELECTED_PATH_KEY } from './selection';
import type { ProjectTreeNode } from '@/utils/project-tree';

type Mode = 'rename' | 'new-file' | 'new-folder' | 'delete';

interface Props {
  node: ProjectTreeNode;
  /** 巢狀深度，根層為 0 */
  depth?: number;
}

const INDENT_PX = 12;
const ROW_PADDING_PX = 8;
/** 箭頭欄寬的一半，讓導引線對齊上層資料夾的箭頭中心 */
const CARET_CENTER_PX = 6;
const { node, depth = 0 } = defineProps<Props>();

const projectStore = useProjectStore();
const isOpen = ref(true);
const { mode, error, openKey, setMode, closeAfterPointer, keepOpen } = useEntryMode<Mode>();
const selectedPath = inject(SELECTED_PATH_KEY, ref(null));
const rowButtonRef = useTemplateRef<HTMLButtonElement>('rowButton');
const cancelDeleteRef = useTemplateRef<HTMLButtonElement>('cancelDelete');

const isFolder = computed(() => node.kind === 'folder');

const isActive = computed(() => projectStore.activePath === node.path);

const actionRowClass = computed(() => {
  if (mode.value === 'delete') return 'bg-red-500/14';

  if (isActive.value) return 'bg-primary/12';

  return 'focus-within:bg-white/6 hover:bg-white/6';
});

/** 觸控時顯示動作按鈕的列：最後點選的那一列；其餘列在觸控時收起，把寬度讓給檔名 */
const isSelected = computed(() => selectedPath.value === node.path);

const indent = computed(() => ({ paddingLeft: `${depth * INDENT_PX + ROW_PADDING_PX}px` }));

const childIndent = computed(() => ({ paddingLeft: `${(depth + 1) * INDENT_PX + ROW_PADDING_PX}px` }));

const guide = computed(() => ({ '--guide-left': `${depth * INDENT_PX + ROW_PADDING_PX + CARET_CENTER_PX}px` }));

const icon = computed(() => {
  if (!isFolder.value) return getFileIcon(node.path);

  return { icon: isOpen.value ? 'fa-solid fa-folder-open' : 'fa-solid fa-folder', colorClass: 'text-primary' };
});

function startCreating(nextMode: 'new-file' | 'new-folder') {
  isOpen.value = true;
  setMode(nextMode);
}

/** 進入刪除確認時一併選取這一列 */
async function startDeleting() {
  selectedPath.value = node.path;
  setMode('delete');
  await nextTick();
  cancelDeleteRef.value?.focus();
}

/** 取消刪除時把焦點還給這一列，鍵盤使用者不必從頭找回位置 */
async function cancelDeleting() {
  setMode(null);
  await nextTick();
  rowButtonRef.value?.focus();
}

/** 按住 Enter 時略過自動重複的 keydown：上面兩處把焦點移到別顆按鈕後，同一次按鍵不該接著觸發它 */
function ignoreRepeatedEnter(event: KeyboardEvent) {
  if (event.repeat) event.preventDefault();
}

function onSelect() {
  selectedPath.value = node.path;

  if (isFolder.value) {
    isOpen.value = !isOpen.value;

    return;
  }

  projectStore.setActivePath(node.path);
}

function onCreate(name: string) {
  const path = joinEntryPath(node.path, name);
  const isNewFile = mode.value === 'new-file';

  error.value = isNewFile ? projectStore.createFile(path) : projectStore.createFolder(path);

  if (error.value) return;

  if (isNewFile) projectStore.setActivePath(path);

  setMode(null);
}

/** 改名後選取跟著搬到新路徑（選取的是這一列或它底下的項目時），和 store 搬移分頁的規則相同 */
function followRename(from: string, to: string) {
  const selected = selectedPath.value;

  if (selected === null || (selected !== from && !isInside(selected, from))) return;

  selectedPath.value = `${to}${selected.slice(from.length)}`;
}

function onRename(name: string) {
  const from = node.path;
  const to = normalizePath(joinEntryPath(getDirName(from), name));

  error.value = projectStore.renameEntry(from, to);

  if (error.value) return;

  followRename(from, to);
  setMode(null);
}

function onDelete() {
  projectStore.deleteEntry(node.path);
}

watch(selectedPath, path => {
  if (mode.value === 'delete' && path !== node.path) {
    setMode(null);
  }
});
</script>

<template>
  <li
    role="treeitem"
    :aria-label="node.name"
    :aria-expanded="isFolder ? isOpen : undefined"
    :aria-selected="isFolder ? undefined : isActive"
  >
    <file-tree-input
      v-if="mode === 'rename'"
      :key="openKey"
      :label="`Rename ${node.name}`"
      :initial-value="node.name"
      :error
      :style="indent"
      @submit="onRename"
      @cancel="setMode(null)"
      @blur="closeAfterPointer"
      @focus="keepOpen"
    />

    <div
      v-else
      :class="[
        'group relative flex h-6.5 items-center gap-1 pr-1.5 text-[13px] transition-colors',
        isActive
          ? 'before:bg-primary text-white before:absolute before:inset-y-0 before:left-0 before:w-0.5'
          : 'text-gray-300',
        actionRowClass,
      ]"
      @keydown.enter="ignoreRepeatedEnter"
    >
      <button
        ref="rowButton"
        type="button"
        class="focus-visible:inset-ring-primary flex h-full min-w-0 flex-1 items-center gap-1.5 text-left outline-none focus-visible:inset-ring"
        :style="indent"
        @click="onSelect"
      >
        <font-awesome-icon
          v-if="isFolder"
          icon="fa-solid fa-angle-right"
          :class="['w-3 shrink-0 text-[10px] text-gray-500 transition-transform', { 'rotate-90': isOpen }]"
        />

        <font-awesome-icon
          :icon="icon.icon"
          :class="['w-3.5 shrink-0 text-[13px]', icon.colorClass]"
        />
        <span class="truncate">{{ node.name }}</span>
      </button>

      <div
        v-if="mode === 'delete'"
        class="flex gap-1 text-[11px] leading-4.5"
      >
        <button
          type="button"
          class="rounded bg-red-600 px-1.5 text-white hover:bg-red-500"
          :aria-label="`Confirm delete ${node.name}`"
          @click="onDelete"
        >
          Delete
        </button>
        <button
          ref="cancelDelete"
          type="button"
          class="rounded bg-white/10 px-1.5 text-gray-300 hover:bg-white/18"
          @click="cancelDeleting"
        >
          Cancel
        </button>
      </div>

      <div
        v-else
        role="group"
        :aria-label="`Actions for ${node.name}`"
        :class="[
          'flex gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100',
          isSelected ? 'pointer-coarse:opacity-100' : 'pointer-coarse:hidden',
        ]"
      >
        <template v-if="isFolder">
          <button
            type="button"
            class="btn-icon size-5 text-[11px]"
            :aria-label="`New file in ${node.name}`"
            :title="`New file in ${node.name}`"
            @click="startCreating('new-file')"
          >
            <font-awesome-icon icon="fa-solid fa-file-circle-plus" />
          </button>
          <button
            type="button"
            class="btn-icon size-5 text-[11px]"
            :aria-label="`New folder in ${node.name}`"
            :title="`New folder in ${node.name}`"
            @click="startCreating('new-folder')"
          >
            <font-awesome-icon icon="fa-solid fa-folder-plus" />
          </button>
        </template>

        <button
          type="button"
          class="btn-icon size-5 text-[11px]"
          :aria-label="`Rename ${node.name}`"
          :title="`Rename ${node.name}`"
          @click="setMode('rename')"
        >
          <font-awesome-icon icon="fa-solid fa-pen-fancy" />
        </button>

        <button
          type="button"
          class="btn-icon btn-icon-danger size-5 text-[11px]"
          :aria-label="`Delete ${node.name}`"
          :title="`Delete ${node.name}`"
          @click="startDeleting"
        >
          <font-awesome-icon icon="fa-solid fa-trash" />
        </button>
      </div>
    </div>

    <ul
      v-if="isFolder && isOpen"
      role="group"
      class="relative before:pointer-events-none before:absolute before:inset-y-0 before:left-(--guide-left) before:w-px before:bg-white/8"
      :style="guide"
    >
      <li
        v-if="mode === 'new-file' || mode === 'new-folder'"
        role="none"
      >
        <file-tree-input
          :key="openKey"
          :label="mode === 'new-file' ? 'New file name' : 'New folder name'"
          :error
          :style="childIndent"
          @submit="onCreate"
          @cancel="setMode(null)"
          @blur="closeAfterPointer"
          @focus="keepOpen"
        />
      </li>

      <file-tree-node
        v-for="child in node.children"
        :key="child.path"
        :node="child"
        :depth="depth + 1"
      />
    </ul>
  </li>
</template>
