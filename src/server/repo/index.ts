import { env } from '../env';
import { makeMemoryRepo } from './memory';
import { makeSupabaseRepo } from './supabase';
import type { Repo } from './types';

// Held on globalThis so every route bundle in one process shares a single in-memory store.
const g = globalThis as typeof globalThis & { __santaRepo?: Repo };

export function getRepo(): Repo {
  if (env.repo === 'supabase') {
    g.__santaRepo ??= makeSupabaseRepo();
  } else {
    g.__santaRepo ??= makeMemoryRepo();
  }
  return g.__santaRepo;
}

/** Tests: drop the shared repo so the next `getRepo()` builds a fresh, empty one. */
export function resetMemoryRepo(): void {
  g.__santaRepo = undefined;
}

export type { Repo } from './types';
