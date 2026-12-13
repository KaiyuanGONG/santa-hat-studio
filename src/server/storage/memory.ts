import type { Storage, StoredObject } from './types';

export function makeMemoryStorage(store: Map<string, StoredObject>): Storage {
  return {
    async put(key, bytes, contentType) {
      store.set(key, { bytes: new Uint8Array(bytes), contentType });
    },
    async get(key) {
      return store.get(key) ?? null;
    },
    async delete(key) {
      store.delete(key);
    },
  };
}
