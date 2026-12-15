<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';

defineOptions({ name: 'HorizontalScroll' });

const scrollerRef = useTemplateRef('scrollerRef');
const contentRef = useTemplateRef('contentRef');
const metrics = ref({ scrollLeft: 0, scrollWidth: 0, clientWidth: 0 });
/** 容器變寬變窄、內容增減都要重新量測，所以兩個都觀察 */
const resizeObserver = new ResizeObserver(update);
/** 拖動指示條的起點（按下時的指標位置與捲動位置）；沒有在拖時是 null */
const dragStart = ref<{ pointerX: number; scrollLeft: number } | null>(null);

const isOverflowing = computed(() => metrics.value.scrollWidth > metrics.value.clientWidth);

/** 指示條佔軌道的百分比：長度是可視範圍佔全部內容的比例，位置是已捲過的比例 */
const thumbStyle = computed(() => {
  const { scrollLeft, scrollWidth, clientWidth } = metrics.value;

  return {
    width: `${(clientWidth / scrollWidth) * 100}%`,
    transform: `translateX(${(scrollLeft / clientWidth) * 100}%)`,
  };
});

function update() {
  const scroller = scrollerRef.value;

  if (!scroller) return;

  metrics.value = {
    scrollLeft: scroller.scrollLeft,
    scrollWidth: scroller.scrollWidth,
    clientWidth: scroller.clientWidth,
  };
}

/** 一般滑鼠只有垂直滾輪，在容器上滾動時改成左右捲；觸控板的水平滑動瀏覽器本來就會處理 */
function onWheel({ currentTarget, deltaX, deltaY }: WheelEvent) {
  if (!(currentTarget instanceof HTMLElement) || Math.abs(deltaY) <= Math.abs(deltaX)) return;

  currentTarget.scrollLeft += deltaY;
}

function onThumbPointerDown(event: PointerEvent) {
  const scroller = scrollerRef.value;

  if (event.button !== 0 || !scroller || !(event.currentTarget instanceof HTMLElement)) return;

  // 按住後指標移出指示條、甚至移到 iframe 上，事件仍會送到指示條
  event.currentTarget.setPointerCapture(event.pointerId);
  dragStart.value = { pointerX: event.clientX, scrollLeft: scroller.scrollLeft };
}

function onThumbPointerMove(event: PointerEvent) {
  const scroller = scrollerRef.value;

  if (!dragStart.value || !scroller) return;

  const { scrollWidth, clientWidth } = metrics.value;
  // 指示條是內容的縮小版，所以它移動的距離要放大回內容的比例；超出範圍由瀏覽器自己擋
  const moveRatio = scrollWidth / clientWidth;
  const pointerDelta = event.clientX - dragStart.value.pointerX;

  scroller.scrollLeft = dragStart.value.scrollLeft + pointerDelta * moveRatio;
}

function onThumbPointerUp() {
  dragStart.value = null;
}

onMounted(() => {
  if (scrollerRef.value) {
    resizeObserver.observe(scrollerRef.value);
  }

  if (contentRef.value) {
    resizeObserver.observe(contentRef.value);
  }

  update();
});

onBeforeUnmount(() => resizeObserver.disconnect());
</script>

<template>
  <div class="group/scroll relative">
    <div
      ref="scrollerRef"
      data-testid="horizontal-scroller"
      class="h-full scrollbar-none overflow-x-auto"
      @scroll.passive="update"
      @wheel.passive="onWheel"
    >
      <div
        ref="contentRef"
        data-testid="horizontal-scroll-content"
        class="h-full w-max min-w-full"
      >
        <slot />
      </div>
    </div>

    <div
      v-if="isOverflowing"
      data-testid="scroll-thumb"
      :class="[
        'absolute bottom-0 left-0 h-0.75 touch-none rounded-full transition-[opacity,background-color] select-none hover:bg-white/50',
        'after:absolute after:inset-x-0 after:-top-1.5 after:bottom-0',
        dragStart
          ? 'bg-white/50 opacity-100'
          : 'bg-white/30 opacity-0 group-focus-within/scroll:opacity-100 group-hover/scroll:opacity-100',
      ]"
      :style="thumbStyle"
      @pointerdown.prevent="onThumbPointerDown"
      @pointermove="onThumbPointerMove"
      @pointerup="onThumbPointerUp"
      @pointercancel="onThumbPointerUp"
    ></div>
  </div>
</template>
