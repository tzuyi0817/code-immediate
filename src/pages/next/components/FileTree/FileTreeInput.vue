<script setup lang="ts">
import { onMounted, ref, useTemplateRef, watch } from 'vue';
import { ENTRY_ERROR_MESSAGES } from './messages';
import type { ProjectEntryError } from '@/types/project';

interface Props {
  /** 輸入框的無障礙名稱 */
  label: string;
  /** 改名時帶入目前的名稱 */
  initialValue?: string;
  /** 上一次送出被拒絕的原因 */
  error?: ProjectEntryError | null;
}

interface Emits {
  /** 按下 Enter 送出名稱 */
  submit: [value: string];
  /** 按下 Escape 或輸入框失去焦點 */
  cancel: [];
}

const { initialValue = '', label } = defineProps<Props>();
const emit = defineEmits<Emits>();

const inputRef = useTemplateRef<HTMLInputElement>('input');
const value = ref(initialValue);

function initialize() {
  value.value = initialValue;
  inputRef.value?.focus();
  inputRef.value?.select();
}

watch(() => label, initialize);

onMounted(initialize);
</script>

<template>
  <div class="py-0.5 pr-1.5 pl-2">
    <input
      ref="input"
      v-model="value"
      type="text"
      spellcheck="false"
      autocomplete="off"
      :class="[
        'bg-editor h-5.5 w-full rounded border px-1.5 text-[13px] text-white ring-2 outline-none',
        error ? 'border-red-400 ring-red-400/20' : 'border-primary ring-primary/20',
      ]"
      :aria-label="label"
      :aria-invalid="Boolean(error)"
      @keydown.enter.prevent="emit('submit', value)"
      @keydown.esc.prevent="emit('cancel')"
      @blur="emit('cancel')"
    />
    <p
      v-if="error"
      role="alert"
      class="mt-1 rounded bg-red-500/12 px-1.5 py-0.5 text-[11px] leading-snug text-red-300"
    >
      {{ ENTRY_ERROR_MESSAGES[error] }}
    </p>
  </div>
</template>
