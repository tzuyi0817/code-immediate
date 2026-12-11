import {
  BASE_STYLE,
  createIndexHtml,
  createPackageJson,
  createTsConfig,
  TEMPLATE_VERSIONS,
  VITE_ENV_FILE,
} from './shared';
import type { ProjectFile } from '@/types/project';

const VITE_CONFIG = `import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [vue()],
});
`;

const MAIN_TS = `import { createApp } from 'vue';
import App from './App.vue';
import './style.css';

createApp(App).mount('#app');
`;

const APP_VUE = `<script setup lang="ts">
import { ref } from 'vue';
import MessageInput from './components/MessageInput.vue';

const message = ref('Hello Vue!');
</script>

<template>
  <h1>{{ message }}</h1>
  <message-input v-model="message" />
</template>
`;

const MESSAGE_INPUT_VUE = `<script setup lang="ts">
const message = defineModel<string>({ required: true });
</script>

<template>
  <input
    v-model="message"
    type="text"
    aria-label="Message"
  />
</template>
`;

/** Vue 3 單檔元件專案（合併原本的 Vue 與 VueSFC 模板） */
export const VUE_TEMPLATE: readonly ProjectFile[] = [
  {
    path: 'package.json',
    content: createPackageJson({
      dependencies: { vue: TEMPLATE_VERSIONS.vue },
      devDependencies: { '@vitejs/plugin-vue': TEMPLATE_VERSIONS.pluginVue },
    }),
  },
  { path: 'index.html', content: createIndexHtml({ entry: 'src/main.ts', body: '<div id="app"></div>' }) },
  { path: 'vite.config.ts', content: VITE_CONFIG },
  { path: 'tsconfig.json', content: createTsConfig({ jsx: 'preserve' }) },
  { path: 'src/main.ts', content: MAIN_TS },
  { path: 'src/App.vue', content: APP_VUE },
  { path: 'src/components/MessageInput.vue', content: MESSAGE_INPUT_VUE },
  { path: 'src/style.css', content: BASE_STYLE },
  VITE_ENV_FILE,
];
