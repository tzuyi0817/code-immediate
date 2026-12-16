import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { DEFAULT_TEMPLATE_MAP, TEMPLATE_MAP } from '@/constants/template';
import { getCode } from '@/services/http';
import { useFlagStore } from '@/store/modules/flag';
import { deepClone } from '@/utils/common';
import { loadParseSources } from '@/utils/load-parse';
import type { CodeModel, CodeTemplate, CodeTemplateMap, Languages } from '@/types/code-content';

type CodeMap = Partial<CodeTemplateMap>;

interface ContentAction<T> {
  type: T;
  code?: string;
  language?: Languages;
  resources?: string[];
}

const DEFAULT_CODE_CONTENT: CodeTemplateMap = {
  HTML: {
    language: 'HTML',
    content: '',
  },
  CSS: {
    language: 'CSS',
    content: '',
    resources: [],
  },
  JS: {
    language: 'JavaScript',
    content: '',
    resources: [],
  },
  VUE: {
    language: 'Vue',
    content: '',
  },
};

export const useCodeContentStore = defineStore(
  'code-content',
  () => {
    const codeContent = ref<CodeTemplateMap>(deepClone(DEFAULT_CODE_CONTENT));
    const codeTemplate = ref<CodeTemplate>('ES6');
    const codeId = ref('');
    const codeTitle = ref('');
    const currentModel = ref<CodeModel>('HTML');
    const offsetCodeWrap = ref('45vw');
    const previewWidth = ref('55vw');
    let linkedTemplate: CodeTemplate | null = null;

    const isSFC = computed(() => codeTemplate.value === 'VueSFC');

    function commitCodeContent(next: CodeTemplateMap) {
      codeContent.value = next;

      if (linkedTemplate) {
        TEMPLATE_MAP[linkedTemplate] = next;
      }
    }

    function setCodeMap(map: CodeMap) {
      linkedTemplate = null;
      codeContent.value = { ...codeContent.value, ...map };
    }

    function setCodeContent<T extends CodeModel>({ type, code = '' }: ContentAction<T>) {
      commitCodeContent({ ...codeContent.value, [type]: { ...codeContent.value[type], content: code } });
    }

    function setCodeLanguage<T extends CodeModel>({ type, language }: ContentAction<T>) {
      const nextLanguage = language ?? DEFAULT_CODE_CONTENT[type].language;

      commitCodeContent({ ...codeContent.value, [type]: { ...codeContent.value[type], language: nextLanguage } });
    }

    function setCodeResource<T extends CodeModel>({ type, resources }: ContentAction<T>) {
      commitCodeContent({ ...codeContent.value, [type]: { ...codeContent.value[type], resources: resources ?? [] } });
    }

    function setCodeTemplate(template: CodeTemplate) {
      codeTemplate.value = template;
    }

    function setTemplateMap() {
      const defaultTemplateMap = deepClone(DEFAULT_TEMPLATE_MAP);

      Object.assign(TEMPLATE_MAP, defaultTemplateMap);
      TEMPLATE_MAP[codeTemplate.value] = codeContent.value;
      linkedTemplate = codeTemplate.value;
    }

    function setCodeId(id: string) {
      codeId.value = id;
    }

    function setCodeTitle(title: string) {
      codeTitle.value = title;
    }

    async function setCode(id: string) {
      const { setCodeLoading } = useFlagStore();

      setCodeLoading(true);
      setCodeId(id);

      try {
        const { resultMap } = await getCode(id);

        if (!resultMap) {
          return;
        }

        const { title, HTML, CSS, JS, VUE, codeTemplate: template } = resultMap.code;

        await loadParseSources({ HTML, CSS, JS });
        setCodeMap({ HTML, CSS, JS, VUE });
        setCodeTemplate(template);
        setCodeTitle(title);
        setTemplateMap();
      } finally {
        setCodeLoading(false);
      }
    }

    return {
      codeContent,
      codeTemplate,
      codeId,
      codeTitle,
      currentModel,
      offsetCodeWrap,
      previewWidth,
      isSFC,
      setCodeMap,
      setCodeContent,
      setCodeLanguage,
      setCodeResource,
      setCodeTemplate,
      setTemplateMap,
      setCodeId,
      setCodeTitle,
      setCode,
    };
  },
  {
    persist: {
      storage: localStorage,
      pick: ['codeContent', 'codeTemplate', 'codeTitle', 'currentModel', 'offsetCodeWrap', 'previewWidth'],
    },
  },
);
