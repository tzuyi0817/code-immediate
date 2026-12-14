<script setup lang="ts">
import { ref } from 'vue';
import { Popup } from '@/components/common';
import { PROJECT_TEMPLATES, type ProjectTemplate } from '../../template';

interface Props {
  /** 專案目前與哪一份樣板原樣相同；改過之後為 null */
  current: ProjectTemplate | null;
  /** 有未存檔的變更時，取代專案前要先確認 */
  isDirty: boolean;
  disabled?: boolean;
}

interface Emits {
  select: [template: ProjectTemplate];
}

defineOptions({ name: 'TemplateMenu' });

const { current, isDirty, disabled = false } = defineProps<Props>();
const emits = defineEmits<Emits>();
/** 等待確認的樣板；彈窗關閉的動畫期間仍要顯示名稱，所以關閉時不清掉 */
const pending = ref<ProjectTemplate | null>(null);
const isConfirming = ref(false);

function choose(template: ProjectTemplate) {
  if (isDirty) {
    pending.value = template;
    isConfirming.value = true;

    return;
  }

  // 已經是這份樣板的原樣，再取代一次只會白白重新安裝
  if (template === current) return;

  emits('select', template);
}

function confirm() {
  isConfirming.value = false;

  if (pending.value) {
    emits('select', pending.value);
  }
}

function cancel() {
  isConfirming.value = false;
}
</script>

<template>
  <div class="border-divider bg-panel flex h-9 shrink-0 items-center gap-3 border-b-2 px-3 text-xs text-gray-300">
    <div
      role="group"
      aria-label="Templates"
      class="flex items-center gap-1"
    >
      <span class="mr-1 text-gray-500">Template</span>

      <button
        v-for="(_, template) in PROJECT_TEMPLATES"
        :key="template"
        type="button"
        :aria-pressed="template === current"
        :disabled="disabled"
        :class="[
          'no-scale rounded px-2 py-0.5 transition-colors disabled:opacity-50',
          template === current ? 'bg-primary text-black' : 'hover:bg-white/10 hover:text-white',
        ]"
        @click="choose(template)"
      >
        {{ template }}
      </button>
    </div>

    <popup v-model="isConfirming">
      <template #header>Replace project</template>

      <template #content>
        <div class="flex items-start gap-3 pt-1">
          <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
            <font-awesome-icon icon="fa-solid fa-triangle-exclamation" />
          </span>

          <div class="text-sm leading-6">
            <p class="text-gray-800">Replace the project with the {{ pending }} template?</p>
            <p class="text-gray-500">Your unsaved changes will be lost.</p>
          </div>
        </div>

        <div class="mt-6 flex justify-end gap-2">
          <button
            type="button"
            class="btn btn-gray px-4"
            @click="cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn btn-red px-4"
            @click="confirm"
          >
            Replace
          </button>
        </div>
      </template>
    </popup>
  </div>
</template>
