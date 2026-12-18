import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { CodeModel } from '@/types/code-content';

type ModelFlagMap = Record<CodeModel, boolean>;

function createModelFlagMap(): ModelFlagMap {
  return { HTML: false, CSS: false, JS: false, VUE: false };
}

export const useFlagStore = defineStore('flag', () => {
  const isLoading = ref(false);
  const loadingType = ref('');
  const isStartDrag = ref(false);
  const isCreateProject = ref(false);
  const isCodeLoading = ref(false);
  const isChangeCode = ref(false);
  const formatterMap = ref(createModelFlagMap());
  const EmbedMap = ref(createModelFlagMap());

  const isFormatter = computed(() => Object.values(formatterMap.value).some(Boolean));

  function setLoading({ type, isOpen }: { type: string; isOpen: boolean }) {
    loadingType.value = type;
    isLoading.value = isOpen;
  }

  function setFormatter({ model, isFormatter: isFormat }: { model: CodeModel; isFormatter: boolean }) {
    formatterMap.value = { ...formatterMap.value, [model]: isFormat };
  }

  function setDragFlag(isDrag: boolean) {
    isStartDrag.value = isDrag;
  }

  function setCreateProjectFlag(isCreate: boolean) {
    isCreateProject.value = isCreate;
  }

  function setCodeLoading(isLoad: boolean) {
    isCodeLoading.value = isLoad;
  }

  function setChangeCodeFlag(isChange: boolean) {
    isChangeCode.value = isChange;
  }

  function setEmbedFlag({ model, isEmbed }: { model: CodeModel; isEmbed: boolean }) {
    EmbedMap.value = { ...EmbedMap.value, [model]: isEmbed };
  }

  return {
    isLoading,
    loadingType,
    isStartDrag,
    isCreateProject,
    isCodeLoading,
    isChangeCode,
    formatterMap,
    EmbedMap,
    isFormatter,
    setLoading,
    setFormatter,
    setDragFlag,
    setCreateProjectFlag,
    setCodeLoading,
    setChangeCodeFlag,
    setEmbedFlag,
  };
});
