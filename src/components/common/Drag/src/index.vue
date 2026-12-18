<script setup lang="ts">
import { computed } from 'vue';
import { useDrag } from '@/hooks/use-drag';
import type { DragOffset } from '@/types/drag';

interface Props {
  direction: 'x' | 'y';
  dragA?: string;
  dragB?: string;
  dragC?: string;
  unit?: '%' | 'vh' | 'vw';
  typeC?: 'next' | 'previous';
  limit?: Record<'min' | 'max', number>;
  /** 細分隔線：平常只是一條線，滑鼠移上去才亮起；預設是舊版 18px 的把手 */
  thin?: boolean;
}

interface DragTarget {
  offset: number;
  drag?: string;
  type: 'A' | 'B';
}

defineOptions({ name: 'Drag' });

/** 兩種外觀各自的底色樣式與粗細；`after` 是把細線的可點擊範圍往外擴 3px */
const APPEARANCES = {
  handle: { base: 'code-drag', x: 'w-[18px]', y: 'min-h-[18px]' },
  thin: {
    base: 'relative z-1 select-none bg-divider transition-colors hover:bg-primary/70 active:bg-primary/70 after:absolute',
    x: 'w-1 after:inset-y-0 after:-inset-x-[3px]',
    y: 'min-h-1 after:inset-x-0 after:-inset-y-[3px]',
  },
};

const { direction, dragA, dragB, dragC, unit = '%', typeC, limit = { min: 0, max: 100 }, thin } = defineProps<Props>();
const emit = defineEmits(['update:dragA', 'update:dragB', 'update:dragC']);
const cursor = computed(() => (direction === 'x' ? 'cursor-col-resize' : 'cursor-row-resize'));
const appearance = computed(() => APPEARANCES[thin ? 'thin' : 'handle']);

const { startDrag } = useDrag(dragCallback);

function dragCallback(offset: DragOffset) {
  const offsetA = dragA ? calculateOffset(dragA, offset[direction]) : 50;
  const offsetB = dragB ? calculateOffset(dragB, -offset[direction]) : 50;

  if (offsetA <= 0 && typeC === 'previous') {
    multiDrag(offset[direction], { offset: offsetB, drag: dragB, type: 'B' });
    return;
  }
  if (offsetB <= 0 && typeC === 'next') {
    multiDrag(-offset[direction], { offset: offsetA, drag: dragA, type: 'A' });
  }
  if (offsetA <= limit.min || offsetB <= limit.min) return;
  if (offsetA >= limit.max || offsetB >= limit.max) return;
  if (dragA) updateDrag('A', `${offsetA}${unit}`);
  if (dragB) updateDrag('B', `${offsetB}${unit}`);
}

function multiDrag(offset: number, target: DragTarget) {
  const offsetC = dragC ? calculateOffset(dragC, offset) : 0;

  if (offsetC <= 0) return;
  if (target.drag) updateDrag(target.type, `${target.offset}${unit}`);
  if (dragC) updateDrag('C', `${offsetC}${unit}`);
}

function updateDrag(type: 'A' | 'B' | 'C', value: string) {
  emit(`update:drag${type}`, value);
}

function calculateOffset(drag: string, offset: number) {
  const result = (+drag.slice(0, -unit.length) / 100 + offset) * 100;

  return Number.isNaN(result) ? 0 : result;
}
</script>

<template>
  <div
    :class="[appearance.base, cursor, appearance[direction]]"
    title="drag"
    @mousedown="startDrag"
  >
    <slot />
  </div>
</template>

<style lang="css" scoped>
.code-drag {
  user-select: none;
  z-index: 1;
  border: 1px solid rgb(54 65 83 / 0.6);
  background-color: #000000;
}
</style>
