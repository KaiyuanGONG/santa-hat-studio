import { env } from '../env';
import { makeMemoryStorage } from './memory';
import { makeSupabaseStorage } from './supabase';
import type { Storage, StoredObject } from './types';

// Held on globalThis so every route bundle in one process shares a single in-memory store.
const g = globalThis as typeof globalThis & {
  __santaStorage?: Map<string, StoredObject>;
  __santaSupabaseStorage?: Storage;
};

export function getStorage(): Storage {
  if (env.repo === 'supabase') {
    g.__santaSupabaseStorage ??= makeSupabaseStorage();
    return g.__santaSupabaseStorage;
  }
  g.__santaStorage ??= new Map();
  return makeMemoryStorage(g.__santaStorage);
}

/** Tests: empty the shared in-memory store. */
export function resetMemoryStorage(): void {
  g.__santaStorage?.clear();
}

export type { Storage } from './types';
