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
      class="popup"
      role="dialog"
    >
      <template v-if="isDisplayPopup">
        <div
          class="popup-overlay"
          role="presentation"
          @click="manualClosePopup"
        ></div>

        <div
          ref="containerRef"
          class="popup-container"
          v-bind="$attrs"
        >
          <div class="popup-header">
            <h3><slot name="header" /></h3>

            <font-awesome-icon
              icon="fa-solid fa-xmark"
              class="popup-close"
              :class="{ disabled: disabledClose }"
              aria-label="fa-xmark"
              :aria-hidden="false"
              @click.stop="manualClosePopup"
            />
          </div>

          <div
            class="popup-content"
            v-bind="contentAttrs"
          >
            <slot name="content" />
          </div>
        </div>
      </template>
    </div>
  </teleport>
</template>

<style scoped lang="css">
.popup {
  position: fixed;
  user-select: none;
  z-index: 20;
}

.popup-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-color: rgb(10 12 16 / 0.55);
  backdrop-filter: blur(2px);
  animation: popup-overlay-in 200ms cubic-bezier(0.4, 0, 0.2, 1);
}

.popup-container {
  position: fixed;
  top: 50%;
  left: 50%;
  width: 90%;
  max-width: 576px;
  border-radius: 12px;
  overflow: hidden;
  color: #1e2939;
  background-color: #ffffff;
  box-shadow:
    0 0 0 1px rgb(0 0 0 / 0.06),
    0 24px 48px -12px rgb(0 0 0 / 0.45),
    0 8px 16px -8px rgb(0 0 0 / 0.3);
  transform: translate(-50%, -50%);
}

.popup-container::before {
  content: '';
  display: block;
  height: 3px;
  background-color: var(--color-primary);
}

.popup-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 16px 16px 12px 20px;

  h3 {
    font-size: 16px;
    line-height: 1.5;
    font-weight: 600;
    color: #101828;
  }

  .popup-close {
    flex-shrink: 0;
    box-sizing: border-box;
    width: 28px;
    height: 28px;
    padding: 6px;
    border-radius: 6px;
    color: #6a7282;
    cursor: pointer;
    transition-property: color, background-color, transform;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .popup-close.disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .popup-close:not(.disabled):hover {
    color: #101828;
    background-color: #f3f4f6;
  }

  .popup-close:not(.disabled):active {
    transform: scale(0.9);
  }
}

.popup-content {
  padding: 4px 20px 20px;
  width: 100%;
  max-height: 60dvh;
  display: flex;
  flex-direction: column;
}

@keyframes popup-overlay-in {
  from {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .popup-overlay {
    animation: none;
  }
}
</style>
