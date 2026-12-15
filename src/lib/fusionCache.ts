import type { FusionGuide } from '@/shared/fusion';

// No raw portrait, prompt, page slug or owner key is persisted. Reuse requires
// the same complete local composition, not just a matching starter style.
const STORE = 'finished';
const KEEP = 7 * 24 * 60 * 60 * 1000;
const MAX_PICTURES = 6;
type Record = { at: number; image: Blob };
export type LocalFinish = Record & { key: string };
const memory = new Map<string, Record>();

export async function compositionKey(frame: Blob, hat: Blob, guide: FusionGuide): Promise<string | null> {
  try {
    const { x, y, w, tilt } = guide;
    const bytes = await new Blob([JSON.stringify([frame.size, hat.size, x, y, w, tilt]), frame, hat]).arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return 'natural-v2-' + Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

function trim(memory: Map<string, Record>) {
  const cutoff = Date.now() - KEEP;
  for (const [k, item] of memory) if (item.at < cutoff) memory.delete(k);
  while (memory.size > MAX_PICTURES) memory.delete(memory.keys().next().value!);
}

/** Storage failures (private mode, quota, older WebViews) must not prevent
 * viewing or downloading a result. Prune old records on every access. */
async function localCopy(key: string, value?: Record | null, list?: Map<string, Record>): Promise<Record | undefined> {
  if (value !== undefined) {
    memory.delete(key);
    if (value) memory.set(key, value);
  }
  trim(memory);
  if (value === undefined && !list && memory.has(key)) return memory.get(key);
  if (typeof indexedDB === 'undefined') return;
  return new Promise(resolve => {
    let expired = false;
    const timeout = setTimeout(() => { expired = true; resolve(undefined); }, 1400);
    const finish = (record?: Record) => { clearTimeout(timeout); resolve(record); };
    let open: IDBOpenDBRequest;
    try { open = indexedDB.open('santa-local-portraits', 1); }
    catch { finish(); return; }
    open.onupgradeneeded = () => open.result.createObjectStore(STORE).createIndex('at', 'at');
    open.onblocked = open.onerror = () => finish();
    open.onsuccess = () => {
      const db = open.result;
      if (expired && value === undefined) { db.close(); return; }
      try {
        const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE);
        let hit: Record | undefined, kept = 0;
        if (value === null) store.delete(key);
        else if (value) store.put(value, key);
        const cursor = store.index('at').openCursor(null, 'prev');
        cursor.onsuccess = () => {
          const entry = cursor.result;
          if (!entry) return;
          const item = entry.value as Record;
          if (item.at < Date.now() - KEEP || ++kept > MAX_PICTURES) entry.delete();
          else if (typeof entry.primaryKey === 'string') {
            if (entry.primaryKey === key) hit = item;
            if (item.image instanceof Blob) list?.set(entry.primaryKey, item);
          }
          entry.continue();
        };
        tx.oncomplete = () => { db.close(); finish(hit); };
        tx.onabort = tx.onerror = () => { db.close(); finish(); };
      } catch { db.close(); finish(); }
    };
  });
}

export const recalled = async (id: string) => (await localCopy(id))?.image;
export const rememberFusion = (id: string, image: Blob) => localCopy(id, { at: Date.now(), image });
export const forgetFusion = (id: string) => localCopy(id, null);

/** Called only when the user explicitly opens the private album. */
export async function savedFinishes(): Promise<LocalFinish[]> {
  const local = new Map<string, Record>();
  await localCopy('', undefined, local);
  for (const [k, item] of memory) local.set(k, item);
  return Array.from(local, ([key, item]) => ({ key, ...item }))
    .sort((a, b) => b.at - a.at).slice(0, MAX_PICTURES);
}
