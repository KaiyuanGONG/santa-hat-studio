import { OWNER_LATEST } from './ownership';

// Keep only unpersisted writes here. A silent no-op (or an older value after a quota failure)
// must not turn a new owner into a visitor on client navigation.
const volatile = new Map<string, string | null>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(f => f());

export function readStore(key: string): string | null {
  if (volatile.has(key)) return volatile.get(key) ?? null;
  try { return localStorage.getItem(key); } catch { return null; }
}

export function persisted(key: string, value: string): boolean {
  try { return localStorage.getItem(key) === value; } catch { return false; }
}

export function writeStore(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); } catch { /* verify below */ }
  const ok = persisted(key, value);
  if (ok) volatile.delete(key); else volatile.set(key, value);
  notify();
  return ok;
}

export function rememberOwner(slug: string, token: string): boolean {
  const saved = writeStore('owner:' + slug, token);
  writeStore(OWNER_LATEST, slug);
  return saved;
}

export function removeStore(key: string): void {
  try { localStorage.removeItem(key); volatile.delete(key); } catch { volatile.set(key, null); }
  notify();
}

export function subscribeStore(cb: () => void): () => void {
  listeners.add(cb);
  window.addEventListener('storage', cb);
  return () => { listeners.delete(cb); window.removeEventListener('storage', cb); };
}

// Per-tab UI markers and job IDs only. Never copy a management token, prompt or picture here.
const tab = new Map<string, string>();
export function readTab(key: string): string | null {
  if (tab.has(key)) return tab.get(key)!;
  try { return sessionStorage.getItem(key); } catch { return null; }
}
export function writeTab(key: string, value: string | null): void {
  if (value === null) tab.delete(key); else tab.set(key, value);
  try {
    if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value);
  } catch { /* a reload will forget it */ }
  notify();
}
