import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { User } from '@/types/user';

export const useUserStore = defineStore(
  'user',
  () => {
    const user = ref<Partial<User>>({});

    const isLogin = computed(() => Object.hasOwn(user.value, 'account'));

    function setUser(nextUser: Partial<User>) {
      user.value = nextUser;
    }

    return { user, isLogin, setUser };
  },
  {
    persist: {
      storage: localStorage,
      pick: ['user'],
    },
  },
);
