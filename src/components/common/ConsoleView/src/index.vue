<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue';
import { isImeKey } from '@/utils/keyboard';
import type { ConsoleMessage } from './types';

interface Props {
  /** 要呈現的訊息，由舊到新；訊息從哪裡來由使用端決定。有變動時傳入新的陣列，既有的訊息沿用同一個物件 */
  messages: readonly ConsoleMessage[];
  /** 目前不能執行指令的原因；有值時輸入列唯讀並顯示它，沒有值就能輸入 */
  disabledReason?: string;
}

interface Emits {
  /** 使用者在輸入列按下 Enter；值已去除前後空白 */
  command: [value: string];
}

/** 有專屬樣式的訊息種類；其他種類只套用基本樣式 */
const STYLED_TYPES = new Set(['echo', 'log', 'warn', 'error']);

defineOptions({ name: 'ConsoleView' });

const { messages, disabledReason } = defineProps<Props>();
const emit = defineEmits<Emits>();
const scrollerRef = useTemplateRef<HTMLDivElement>('scroller');
const command = ref('');
/**
 * 每則訊息的 key：以物件本身認，而不是它在陣列裡的位置。
 * 使用端汰換最舊的訊息時，留下的訊息沿用原本的元素，不必整份重新產生。
 */
const messageKeys = new WeakMap<ConsoleMessage, number>();
let nextMessageKey = 0;

function messageKey(message: ConsoleMessage) {
  const key = messageKeys.get(message) ?? nextMessageKey++;

  messageKeys.set(message, key);

  return key;
}

function messageClasses(type: string) {
  return ['console-message', { [type]: STYLED_TYPES.has(type) }];
}

function submitCommand(event: KeyboardEvent) {
  if (disabledReason || isImeKey(event)) return;

  emit('command', command.value.trim());
  command.value = '';
}

/** 捲到最新的訊息；面板從隱藏變回顯示時由使用端呼叫 */
async function scrollToBottom() {
  await nextTick();
  const scroller = scrollerRef.value;

  if (!scroller) return;

  scroller.scrollTop = scroller.scrollHeight;
}

watch(() => messages, scrollToBottom);

defineExpose({ scrollToBottom });
</script>

<template>
  <div class="flex min-h-0 flex-col">
    <div
      ref="scroller"
      role="log"
      aria-label="Console output"
      class="min-h-0 flex-1 overflow-y-auto bg-black/90"
    >
      <template
        v-for="message in messages"
        :key="messageKey(message)"
      >
        <pre
          v-if="'html' in message"
          :class="messageClasses(message.type)"
          v-html="message.html"
        ></pre>
        <pre
          v-else
          :class="messageClasses(message.type)"
          >{{ message.text }}</pre>
      </template>
    </div>

    <div class="flex h-8 shrink-0 items-center bg-black/80 px-2 shadow-md">
      <font-awesome-icon
        icon="fa-solid fa-angle-down"
        aria-label="fa-angle-down"
        :aria-hidden="false"
        class="rotate-270 px-2 text-xs text-gray-300"
      />
      <textarea
        v-model="command"
        aria-label="Console command"
        class="flex-1 bg-transparent font-mono text-sm text-gray-300 placeholder:text-gray-400 focus:outline-none"
        rows="1"
        :readonly="Boolean(disabledReason)"
        :placeholder="disabledReason"
        @keydown.enter.prevent="submitCommand"
      ></textarea>
    </div>
  </div>
</template>

<style lang="css">
.console-message {
  border-bottom: 2px solid var(--color-divider);
  padding: 12px 12px 4px;
  font-size: 14px;
  line-height: calc(1.25 / 0.875);
  color: #ffffff;
  white-space: pre-wrap;

  .html {
    .symbol {
      color: #808080;
    }
    .tag {
      color: #569cd6;
    }
    .string {
      color: #ce9178;
    }
    .attribute {
      color: #9cdcfe;
    }
  }
}

.console-message.echo {
  background-color: rgb(255 255 255 / 0.07);
}

.console-message.log {
  .number {
    color: #b5cea8;
  }
  .string {
    color: #ce9178;
  }
  .atom {
    color: rgb(255 184 106 / 0.8);
  }
  .key {
    color: #9cdcfe;
  }
  .var {
    color: #569cd6;
  }
  .def {
    color: #dcdcaa;
  }
}

.console-message.error {
  background-color: rgb(193 0 7 / 0.4);
}

.console-message.warn {
  background-color: rgb(255 223 32 / 0.2);
  color: #fff085;
}
</style>
