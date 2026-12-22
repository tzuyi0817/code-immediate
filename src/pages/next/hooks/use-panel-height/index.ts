import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

/** 高度的單位；與分隔線（Drag）共用 */
export const HEIGHT_UNIT = 'vh';
/** 面板至少保留的高度（px）：留得住分頁列、一行訊息與輸入列 */
export const MIN_PANEL_HEIGHT = 128;
/** 分隔線的拖曳範圍（vh）：上限留給編輯器與預覽 */
export const PANEL_LIMIT = { min: 10, max: 70 };
const DEFAULT_RATIO = 30;

/**
 * 底部面板的高度，不論怎麼拖、視窗多矮都不低於最小高度。
 *
 * 最小高度由這裡擋，而不是寫 CSS 的 min-height：後者只擋住畫面，
 * 記錄的高度仍會繼續變小，往回拖時要先補完這段差距，面板才會動。
 * 也不換算成分隔線的下限：很矮的視窗會讓下限超過 50vh，Drag 遇到這種範圍會完全拖不動。
 */
export function usePanelHeight() {
  const viewportHeight = ref(innerHeight);
  const ratio = ref(DEFAULT_RATIO);

  /** 最小高度換算成目前視窗的比例 */
  const minRatio = computed(() => (MIN_PANEL_HEIGHT / viewportHeight.value) * 100);

  /** 視窗變矮時以最小高度呈現，但不改動使用者設定的比例，視窗恢復後面板也跟著恢復 */
  const panelHeight = computed({
    get: () => `${Math.max(ratio.value, minRatio.value)}${HEIGHT_UNIT}`,
    set: (height: string) => {
      const nextRatio = Number(height.slice(0, -HEIGHT_UNIT.length));

      ratio.value = Math.min(Math.max(nextRatio, minRatio.value), PANEL_LIMIT.max);
    },
  });

  function updateViewportHeight() {
    viewportHeight.value = innerHeight;
  }

  onMounted(() => addEventListener('resize', updateViewportHeight));
  onBeforeUnmount(() => removeEventListener('resize', updateViewportHeight));

  return panelHeight;
}
