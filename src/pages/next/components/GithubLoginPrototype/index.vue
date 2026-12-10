<script setup lang="ts">
import { ref } from 'vue';
import { waitForOAuthResult } from '@/utils/oauth-relay';

/**
 * 第一期原型：只驗證「COOP same-origin 下，popup 加 BroadcastChannel 能把登入結果傳回來」。
 * 刻意不寫入 store 與 localStorage，正式的登入改寫在第五期。
 */
type LoginStatus = 'idle' | 'waiting' | 'success' | 'error';

const status = ref<LoginStatus>('idle');
const message = ref('');

async function loginGithub() {
  if (status.value === 'waiting') return;

  const { VITE_API_URL } = import.meta.env;

  status.value = 'waiting';
  message.value = 'Waiting for GitHub…';

  // 先開始監聽再開 popup，避免回呼頁搶先廣播
  const result = waitForOAuthResult();

  open(`${VITE_API_URL}/github`, 'github-oauth', 'width=500,height=500');

  try {
    const { account } = await result;

    status.value = 'success';
    message.value = `Logged in as ${account}`;
  } catch (error) {
    status.value = 'error';
    message.value = error instanceof Error ? error.message : 'GitHub login failed';
  }
}
</script>

<template>
  <div class="flex items-center gap-3 bg-gray-900 px-3 py-1 text-xs text-gray-300">
    <button
      type="button"
      class="rounded border border-gray-600 px-2 py-0.5 disabled:opacity-50"
      :disabled="status === 'waiting'"
      @click="loginGithub"
    >
      Log in with GitHub (prototype)
    </button>
    <span
      data-testid="github-login-status"
      :data-status="status"
    >
      {{ message }}
    </span>
  </div>
</template>
