import { strFromU8, strToU8, zlibSync } from 'fflate';
import { isArray, isObject } from '@/utils/check-type';

export function debounce<T extends (...args: Parameters<T>) => ReturnType<T>>(fun: T, delay = 500) {
  if (typeof fun !== 'function') {
    throw new TypeError('The first argument must be a function');
  }

  let timer: ReturnType<typeof setTimeout> | undefined;

  function debounced(this: void, ...args: Parameters<T>) {
    clearTimeout(timer);
    timer = setTimeout(() => fun.apply(this, args), delay);
  }

  function cancel() {
    clearTimeout(timer);
  }

  return Object.assign(debounced, { cancel });
}

export function throttle<T extends (...args: Parameters<T>) => ReturnType<T>>(fun: T, delay = 500) {
  if (typeof fun !== 'function') {
    throw new TypeError('The first argument must be a function');
  }

  let timestamp = 0;

  return function (this: void, ...args: Parameters<T>) {
    const now = Date.now();

    if (now - timestamp <= delay) return;

    fun.apply(this, args);
    timestamp = now;
  };
}

export function sleep(delay = 500) {
  return new Promise(resolve => setTimeout(resolve, delay));
}

export function deepClone<T extends object>(obj: T, hash = new WeakMap()): T {
  if (obj instanceof Date || obj instanceof RegExp) return obj;
  if (hash.has(obj)) return hash.get(obj);

  const descriptors = Object.getOwnPropertyDescriptors(obj);
  const clone = isArray(obj) ? [] : Object.create(Object.getPrototypeOf(obj), descriptors);

  hash.set(obj, clone);
  for (const key of Reflect.ownKeys(obj)) {
    const value = obj[key as keyof T];
    clone[key] = isObject(value) ? deepClone(value, hash) : value;
  }
  return clone;
}

export function utoa(str: string) {
  const buffer = strToU8(str);
  const compressed = zlibSync(buffer, { level: 9 });
  const binary = strFromU8(compressed, true);

  // Uint8Array#toBase64() 尚未進入 baseline widely available（Safari 18.2 / Chrome 140 起），
  // 且無法被打包工具降級，故維持 btoa
  return btoa(binary);
}
