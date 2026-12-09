<script setup lang="ts">
import { onMounted } from 'vue';

function closeInitLoading() {
  const loadingBox = document.querySelector('#init-loading');

  if (!(loadingBox instanceof HTMLElement)) return;

  loadingBox.style.display = 'none';
}

onMounted(closeInitLoading);
</script>

<template>
  <main class="flex h-screen items-center justify-center bg-black text-white">
    <h1>Code Immediate Next</h1>
  </main>
</template>
