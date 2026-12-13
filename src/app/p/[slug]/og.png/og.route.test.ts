import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { setAIForTests } from '@/server/ai';
import { finishHat, hatKey } from '@/server/images';
import { composeOgImage, defaultOgImage } from '@/server/ogImage';
import { resetPreviewForTests } from '@/server/pagePreview';
import { createPage, deletePage, findPage, setDisplay, setWorn } from '@/server/pages';
import { getRepo, resetMemoryRepo } from '@/server/repo';
import { getStorage, resetMemoryStorage } from '@/server/storage';
import { STYLES, starterImage } from '@/shared/display';
import { PRESETS } from '@/shared/hats/kit';
import { GET } from './route';

// The default image can be made to fail (the last-resort test); everything else is the real module.
const failDefault = vi.hoisted(() => ({ on: false }));
vi.mock('@/server/ogImage', async (actual) => {
  const real = await actual<typeof import('@/server/ogImage')>();
  return { ...real, defaultOgImage: () => (failDefault.on ? Promise.reject(new Error('no default')) : real.defaultOgImage()) };
});

let jpeg: Buffer;
let slug: string;
let ownerToken: string;
let fallback: Uint8Array;

beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
  fallback = await defaultOgImage();
});
beforeEach(async () => {
  resetMemoryRepo();
  resetMemoryStorage();
  resetPreviewForTests();
  setAIForTests(null);
  failDefault.on = false;
  ({ page: { slug }, ownerToken } = await createPage({ name: 'Mia', avatar: jpeg, device: 'owner', locale: 'en' }));
});
afterEach(() => vi.restoreAllMocks());

const get = (s: string, query = '') => GET(new Request(`http://x/p/${s}/og.png${query}`), { params: Promise.resolve({ slug: s }) });
const bytes = async (res: Response) => new Uint8Array(await res.arrayBuffer());
const isDefault = async (res: Response) => Buffer.from(await bytes(res)).equals(Buffer.from(fallback));

function expectCached(res: Response) {
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('image/png');
  expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
  expect(res.headers.get('cdn-cache-control')).toBe('public, max-age=3600');
}
function expectUncached(res: Response) {
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('image/png');
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('cdn-cache-control')).toBeNull();
}

/** A renderer that counts its calls and, while `hold` is set, waits until released. */
function countingRenderer() {
  const r = { calls: 0, release: () => {}, held: null as Promise<void> | null };
  const hold = () => { r.held = new Promise<void>((done) => { r.release = done; }); };
  const fn: typeof composeOgImage = async (o) => {
    r.calls++;
    if (r.held) await r.held;
    return composeOgImage(o);
  };
  return { r, hold, fn };
}

/** A plain hat picture in `fill`, through the real finishing step, stored as an AI hat would be. */
async function storedAiHat(fill: string): Promise<string> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><path d="M50 250 Q50 40 150 40 Q250 40 250 250 Z" fill="${fill}"/></svg>`;
  const { webp, image } = await finishHat(await sharp(Buffer.from(svg)).png().toBuffer());
  const key = hatKey(webp);
  await getStorage().put(key, webp, 'image/webp');
  const hat = await getRepo().createHat({ kind: 'ai', source: 'word', sourceHash: `word:${fill}`, deviceId: 'friend', spec: PRESETS.cat, imageKey: key, image, status: 'ready', rarity: 'R' });
  return hat.id;
}

async function give(hatId: string, device: string, on = slug) {
  const page = (await findPage(on))!;
  return getRepo().createGift({ pageId: page.id, hatId, giverName: 'Bo', message: '', deviceId: device, self: false });
}

async function countNear(png: Uint8Array, rgb: [number, number, number]): Promise<number> {
  const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += 3) if (Math.hypot(data[i]! - rgb[0], data[i + 1]! - rgb[1], data[i + 2]! - rgb[2]) < 30) n++;
  return n;
}

test('a real page: 200, a 1200×630 PNG of its own (not the default), cached for an hour', async () => {
  const res = await get(slug);
  expectCached(res);
  const png = await bytes(res);
  expect(await sharp(png).metadata()).toMatchObject({ format: 'png', width: 1200, height: 630 });
  expect(Buffer.from(png).equals(Buffer.from(fallback))).toBe(false);
});

test('a query string is refused with 404 (it would make every request a new render)', async () => {
  for (const q of ['?v=1', '?', '?a=1&b=2']) {
    const res = await get(slug, q);
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
  }
});

test('a legacy page shows only the newest worn AI hat, loaded from storage', async () => {
  await give(await storedAiHat('#2040ff'), 'blue');                        // older than the newest three: not worn
  for (let i = 0; i < 2; i++) await give(await storedAiHat('#c0a020'), `ochre${i}`);
  await give(await storedAiHat('#20c040'), 'green');
  const png = await bytes(await get(slug));
  expect(await countNear(png, [0x20, 0xc0, 0x40])).toBeGreaterThan(1500);   // the newest hat is drawn
  expect(await countNear(png, [0xc0, 0xa0, 0x20])).toBeLessThan(20);
  expect(await countNear(png, [0x20, 0x40, 0xff])).toBeLessThan(20);        // the fourth newest is not
});

test('a gift whose hat row is gone is dropped before the worn rule, as on the page', async () => {
  const blue = await storedAiHat('#2040ff');
  await give(blue, 'old');
  await give('no-such-hat', 'd');                       // newest, but its hat is missing: the page wears blue instead
  const png = await bytes(await get(slug));
  expect(await countNear(png, [0x20, 0x40, 0xff])).toBeGreaterThan(1000);
});

test('a custom knit changes the preview even when its AI generation failed', async () => {
  const bare = Buffer.from(await (await get(slug)).arrayBuffer());
  const hat = await getRepo().createHat({ kind: 'kit', source: 'word', sourceHash: 'word:橡皮擦', deviceId: 'friend', spec: { ...PRESETS.cat, id: 'w1' }, imageKey: null, image: null, status: 'failed', rarity: 'N' });
  await give(hat.id, 'friend');
  const res = await get(slug);
  expect(Buffer.from(await res.clone().arrayBuffer()).equals(bare)).toBe(false);
  expectCached(res);
  expect(await isDefault(res)).toBe(false);
});

test('an unknown slug, a malformed slug and a deleted page get the default image, cacheable (not an error)', async () => {
  const error = vi.spyOn(console, 'error');
  for (const s of ['zzzzzzzzzz', 'not a slug']) {
    const res = await get(s);
    expectCached(res);
    expect(await isDefault(res)).toBe(true);
  }
  await deletePage(slug, ownerToken);
  const res = await get(slug);
  expectCached(res);
  expect(await isDefault(res)).toBe(true);
  expect(error).not.toHaveBeenCalled();
});

test('a missing picture: the default image uncached (no-store, no CDN header) and a logged error, never a 500', async () => {
  const page = (await findPage(slug))!;
  await getStorage().delete(page.avatarKey);
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = await get(slug);
  expectUncached(res);
  expect(await isDefault(res)).toBe(true);
  expect(error).toHaveBeenCalledWith('preview image failed', expect.objectContaining({ page: slug }));
});

test('a picture sharp cannot read: the default image uncached', async () => {
  const page = (await findPage(slug))!;
  await getStorage().put(page.avatarKey, new Uint8Array([1, 2, 3]), 'image/webp');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = await get(slug);
  expectUncached(res);
  expect(await isDefault(res)).toBe(true);
});

test('when even the default image fails: a tiny built-in PNG, 200 and uncached', async () => {
  const page = (await findPage(slug))!;
  await getStorage().delete(page.avatarKey);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  failDefault.on = true;
  const res = await get(slug);
  expectUncached(res);
  expect(await sharp(await bytes(res)).metadata()).toMatchObject({ format: 'png', width: 1, height: 1 });
});

test('a composed preview is kept: the same page and hats are not rendered again; a change of worn hats is', async () => {
  const { r, fn } = countingRenderer();
  resetPreviewForTests(fn);
  const a = await bytes(await get(slug));
  const b = await bytes(await get(slug));
  expect(r.calls).toBe(1);
  expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  const gift = await give(await storedAiHat('#20c040'), 'friend');
  await get(slug);
  expect(r.calls).toBe(2);
  await setWorn(slug, ownerToken, [gift.id]);
  await get(slug);
  await get(slug);
  expect(r.calls).toBe(2); // same main hat even after updating the legacy stack
  await setWorn(slug, ownerToken, []);
  await get(slug);
  expect(r.calls).toBe(3);
});

test('the chosen hat wins over a newer gift, and the fit is part of the preview cache key', async () => {
  const first = await give(await storedAiHat('#2040ff'), 'first');
  const latest = await give(await storedAiHat('#20c040'), 'second');
  const chosen = { main: first.id, featured: [latest.id], fit: null };
  await setDisplay(slug, ownerToken, chosen);
  const original = await bytes(await get(slug));
  expect(await countNear(original, [0x20, 0x40, 0xff])).toBeGreaterThan(1000);
  expect(await countNear(original, [0x20, 0xc0, 0x40])).toBeLessThan(20);
  await setDisplay(slug, ownerToken, { ...chosen, fit: {
    x: 0.6, y: 0.55, w: 0.5, tilt: 0.2, zoom: 1.5, dx: 0, dy: 0.1, mode: 'patch',
  } });
  const changed = await bytes(await get(slug));
  expect(Buffer.from(changed).equals(original)).toBe(false);
  await setDisplay(slug, ownerToken, { ...chosen, main: null });
  const bare = await bytes(await get(slug));
  expect(await countNear(bare, [0x20, 0x40, 0xff])).toBeLessThan(20);
  expect(await countNear(bare, [0x20, 0xc0, 0x40])).toBeLessThan(20);
});

test('every starter selection loads its own local artwork and placement, classic by default', async () => {
  const page = (await findPage(slug))!;
  const self = (await getRepo().listGifts(page.id)).find(g => g.self)!;
  const seen: Parameters<typeof composeOgImage>[0][] = [];
  resetPreviewForTests(async o => { seen.push(o); return fallback; });
  await get(slug);
  for (const starter of STYLES) {
    await setDisplay(slug, ownerToken, { main: self.id, starter, featured: [], fit: null });
    await get(slug);
    const hat = seen.at(-1)!.hats[0];
    expect(hat.image).toMatchObject(starterImage(starter));
    expect((await sharp(hat.webp).metadata()).format).toBe('webp');
  }
  expect(seen).toHaveLength(STYLES.length);
  expect(new Set(seen.map(o => o.hats[0].webp.length)).size).toBe(STYLES.length);
});

test('concurrent requests for the same preview share one render', async () => {
  const { r, hold, fn } = countingRenderer();
  resetPreviewForTests(fn);
  hold();
  const both = Promise.all([get(slug), get(slug)]);
  await vi.waitFor(() => expect(r.calls).toBe(1));
  r.release();
  const [x, y] = await both;
  expectCached(x);
  expectCached(y);
  expect(r.calls).toBe(1);
});

test('at most two renders at once: a third page gets the default image, uncached', async () => {
  const other = async () => (await createPage({ name: 'Bo', avatar: jpeg, device: `d${Math.random()}`, locale: 'en' })).page.slug;
  const [s2, s3] = [await other(), await other()];
  const { r, hold, fn } = countingRenderer();
  resetPreviewForTests(fn);
  hold();
  const first = Promise.all([get(slug), get(s2)]);
  await vi.waitFor(() => expect(r.calls).toBe(2));
  const third = await get(s3);
  expectUncached(third);
  expect(await isDefault(third)).toBe(true);
  r.release();
  for (const res of await first) expectCached(res);
  expectCached(await get(s3));                          // free again
  expect(r.calls).toBe(3);
});
