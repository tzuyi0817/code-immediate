<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useTemplateRef, watch, type HtmlHTMLAttributes } from 'vue';
import { POPUP_ANIMATION_KEYFRAME, POPUP_ANIMATION_OPTIONS } from './constants';

interface Props {
  disabledClose?: boolean;
  contentAttrs?: HtmlHTMLAttributes;
}

interface Emits {
  open: [];
  close: [];
  closed: [];
}

defineOptions({ name: 'Popup', inheritAttrs: false });

const props = defineProps<Props>();
const emits = defineEmits<Emits>();
const isShowPopup = defineModel<boolean>({ default: false });
const containerRef = useTemplateRef('containerRef');
const isDisplayPopup = ref(false);
let animation: Animation | undefined;

async function openPopup() {
  isDisplayPopup.value = true;

  await nextTick();
  if (!containerRef.value) return;

  animation = containerRef.value.animate(POPUP_ANIMATION_KEYFRAME, POPUP_ANIMATION_OPTIONS);
  animation?.play();
  emits('open');
}

function closePopup() {
  if (!animation) return;

  emits('close');
  animation.onfinish = () => {
    destroyAnimation();
    isDisplayPopup.value = false;
    emits('closed');
  };
  animation.reverse();
}

function destroyAnimation() {
  if (!animation) return;

  animation.cancel();
  animation = undefined;
}

watch(
  () => isShowPopup.value,
  isShow => {
    animation?.pause();

    if (isShow) {
      openPopup();
    } else {
      closePopup();
    }
  },
  { immediate: true },
);

function manualClosePopup() {
  if (props.disabledClose) return;

  isShowPopup.value = false;
}

onBeforeUnmount(() => {
  destroyAnimation();
});
</script>

<template>
  <teleport to="body">
    <div
      class="fixed z-20 select-none"
      role="dialog"
    >
      <template v-if="isDisplayPopup">
        <div
          class="animate-fade-in fixed inset-0 bg-[rgb(10_12_16/0.55)] backdrop-blur-[2px] motion-reduce:animate-none"
          role="presentation"
          @click="manualClosePopup"
        ></div>

        <div
          ref="containerRef"
          :class="[
            'fixed top-1/2 left-1/2 w-[90%] max-w-xl transform-[translate(-50%,-50%)] overflow-hidden rounded-xl bg-white text-gray-800',
            'before:bg-primary before:block before:h-0.75',
            'shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_24px_48px_-12px_rgb(0_0_0/0.45),0_8px_16px_-8px_rgb(0_0_0/0.3)]',
          ]"
          v-bind="$attrs"
        >
          <div class="flex w-full items-center justify-between gap-3 pt-4 pr-4 pb-3 pl-5">
            <h3 class="text-base font-semibold text-gray-900"><slot name="header" /></h3>

            <font-awesome-icon
              icon="fa-solid fa-xmark"
              :class="[
                'shrink-0 rounded-md p-1.5 text-base text-gray-500 transition-[color,background-color,transform] duration-150 [--fa-width:1em]',
                disabledClose
                  ? 'cursor-not-allowed opacity-50'
                  : 'cursor-pointer hover:bg-gray-100 hover:text-gray-900 active:scale-90',
              ]"
              aria-label="fa-xmark"
              :aria-hidden="false"
              @click.stop="manualClosePopup"
            />
          </div>

          <div
            class="flex max-h-[60dvh] w-full flex-col px-5 pt-1 pb-5"
            v-bind="contentAttrs"
          >
            <slot name="content" />
          </div>
        </div>
      </template>
    </div>
  </teleport>
</template>
