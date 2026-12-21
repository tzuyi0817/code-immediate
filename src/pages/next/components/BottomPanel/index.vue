<script setup lang="ts" generic="TabId extends string">
import { useId } from 'vue';

defineOptions({ name: 'BottomPanel' });

// 泛型元件的 props 型別會出現在匯出的宣告裡，不能引用檔案內私有的 interface，所以直接寫在這裡
const { tabs } = defineProps<{
  /** 面板的分頁；每個分頁的內容由同名的 slot 提供 */
  tabs: readonly { id: TabId; label: string }[];
}>();
const active = defineModel<TabId>('active', { required: true });
const panelId = useId();

function getTabId(id: TabId) {
  return `${panelId}-tab-${id}`;
}

function getTabpanelId(id: TabId) {
  return `${panelId}-tabpanel-${id}`;
}
</script>

<template>
  <section
    aria-label="Panel"
    class="flex min-h-0 flex-col bg-black"
  >
    <div
      role="tablist"
      aria-label="Panel views"
      class="border-divider flex h-8 shrink-0 border-b-2"
    >
      <button
        v-for="tab in tabs"
        :id="getTabId(tab.id)"
        :key="tab.id"
        type="button"
        role="tab"
        :aria-selected="tab.id === active"
        :aria-controls="getTabpanelId(tab.id)"
        :class="['tab no-scale px-3 text-xs tracking-wide uppercase', { 'tab-active': tab.id === active }]"
        @click="active = tab.id"
      >
        {{ tab.label }}
      </button>
    </div>

    <!-- 切走的分頁不卸載，終端機的行程與畫面才留得住 -->
    <div
      v-for="tab in tabs"
      v-show="tab.id === active"
      :id="getTabpanelId(tab.id)"
      :key="tab.id"
      role="tabpanel"
      :aria-labelledby="getTabId(tab.id)"
      class="min-h-0 flex-1"
    >
      <slot :name="tab.id" />
    </div>
  </section>
</template>
