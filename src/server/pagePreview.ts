import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { STYLES, starterImage } from '@/shared/display';
import type { Starter } from '@/shared/types';
import { displaySchema, visibleDisplay } from './repo/display';
import { composeOgImage, kitHat, type OgHat } from './ogImage';
import { findPage } from './pages';
import { wornIds } from './public';
import { getRepo } from './repo';
import type { HatRow } from './repo/types';
import { getStorage } from './storage';

/** Composed previews kept per instance: at most CACHE_MAX, each for CACHE_MS (an LRU). */
const CACHE_MAX = 50;
const CACHE_MS = 60 * 60 * 1000;
/** Renders running at once per instance; past this a request is answered with the default image. */
const MAX_RENDERS = 2;

const cache = new Map<string, { png: Uint8Array; at: number }>();
const inFlight = new Map<string, Promise<Uint8Array>>();
let render: typeof composeOgImage = composeOgImage;

/** Tests: forget the cached previews and use `fn` (default: the real composer) to render. */
export function resetPreviewForTests(fn?: typeof composeOgImage): void {
  cache.clear();
  inFlight.clear();
  render = fn ?? composeOgImage;
}

function cached(key: string): Uint8Array | null {
  const hit = cache.get(key);
  if (!hit) return null;
  cache.delete(key);
  if (Date.now() - hit.at > CACHE_MS) return null;
  cache.set(key, hit);                         // most recently used last
  return hit.png;
}

function remember(key: string, png: Uint8Array): void {
  cache.delete(key);
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { png, at: Date.now() });
}

async function stored(key: string): Promise<Uint8Array> {
  const obj = await getStorage().get(key);
  if (!obj) throw new Error(`missing object ${key.slice(0, 2)}…`);
  return obj.bytes;
}

/** What the preview draws for a hat: the stored picture or its knitted design. */
async function previewHat(hat: HatRow, starter?: Starter): Promise<OgHat> {
  if (starter && STYLES.includes(starter)) {
    const webp = await readFile(join(process.cwd(), 'public', 'knits', starter + '.webp'));
    return { webp, image: starterImage(starter) };
  }
  if (hat.status === 'ready' && hat.imageKey && hat.image) return { webp: await stored(hat.imageKey), image: hat.image };
  return kitHat(hat.spec);
}

export type PagePreview =
  | { kind: 'page'; png: Uint8Array }
  /** No live page at this slug: the default image is the answer. */
  | { kind: 'missing' }
  /** Too many renders running: answer the default image, uncached. */
  | { kind: 'busy' };

/**
 * Match the visible page's single selected gift. A change to the fit, starter style or AI
 * picture invalidates this instance's cache. Moving hats on the wall does not.
 */
export async function pagePreview(slug: string): Promise<PagePreview> {
  const page = await findPage(slug);
  if (!page) return { kind: 'missing' };
  const repo = getRepo();
  const gifts = await repo.listGifts(page.id);
  const rows = gifts.length ? await repo.getHatsByIds([...new Set(gifts.map((g) => g.hatId))]) : [];
  const hatById = new Map(rows.map((h) => [h.id, h]));
  const live = gifts.filter((g) => hatById.has(g.hatId));
  const ids = live.map(g => g.id);
  const display = visibleDisplay(displaySchema.safeParse(page.display).data, new Set(ids));
  const mainId = display ? display.main : wornIds(page, ids).at(-1);
  const main = live.find(g => g.id === mainId);
  const hat = main && hatById.get(main.hatId);
  const starter = main?.self && hat?.source === 'preset' ? (display?.starter ?? 'classic') : undefined;
  const fit = display?.fit ?? null;

  const key = JSON.stringify([page.slug, page.avatarKey, page.anchor, page.palette.bg, hat?.id, hat?.status, hat?.imageKey, starter, fit]);
  const hit = cached(key);
  if (hit) return { kind: 'page', png: hit };
  let job = inFlight.get(key);
  if (!job) {
    if (inFlight.size >= MAX_RENDERS) return { kind: 'busy' };
    job = (async () => {
      const [avatar, selected] = await Promise.all([stored(page.avatarKey), hat && previewHat(hat, starter)]);
      const png = await render({ avatar, hats: selected ? [selected] : [], anchor: page.anchor, bg: page.palette.bg, fit });
      remember(key, png);
      return png;
    })().finally(() => inFlight.delete(key));
    inFlight.set(key, job);
  }
  return { kind: 'page', png: await job };
}
