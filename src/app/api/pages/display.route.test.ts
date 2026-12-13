import sharp from 'sharp';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { setAIForTests } from '@/server/ai';
import { createGift, removeGift } from '@/server/gifts';
import { makeHat } from '@/server/hats';
import { createPage, setWorn } from '@/server/pages';
import { getRepo, resetMemoryRepo } from '@/server/repo';
import { resetMemoryStorage } from '@/server/storage';
import type { PortraitFit, PublicPage } from '@/shared/types';
import { POST } from './[slug]/display/route';
import { GET } from './[slug]/route';

let jpeg: Buffer;
let slug: string;
let ownerToken: string;
let own: string;
const fit: PortraitFit = { mode: 'photo', x: 0, y: 1, w: 1.55, tilt: -1.3, zoom: 4, dx: -1.5, dy: 1.5 };
const none = { main: null, featured: [], fit: null };
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});
beforeEach(async () => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
  const made = await createPage({ name: 'Mia', avatar: jpeg, device: 'owner', locale: 'en' });
  ({ page: { slug }, ownerToken } = made);
  own = made.page.gifts[0]!.id;
});

const ctx = (s = slug) => ({ params: Promise.resolve({ slug: s }) });
const post = (body: unknown, token = ownerToken, headers: Record<string, string> = {}, s = slug) =>
  POST(new Request('http://x/api/pages/' + s + '/display', {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(token && { 'x-owner-token': token }), ...headers },
  }), ctx(s));
const read = async (): Promise<PublicPage> => (await GET(new Request('http://x'), ctx())).json();
async function give(device: string) {
  const hat = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device, ipHash: 'i' })).hat;
  return (await createGift({ slug, hatId: hat.id, giverName: 'Bo', message: '', device, ipHash: 'i' })).id;
}

test('anonymous reads see the owner choice. Arrivals and legacy worn edits leave it alone', async () => {
  expect((await read()).display).toBeNull();
  const friend = await give('one');
  const display = { main: friend, featured: [own, friend], fit };
  const res = await post(display);
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ display });
  await setWorn(slug, ownerToken, []);
  const next = await give('two');
  expect(await read()).toMatchObject({ worn: [next], display });
  expect((await post(none)).status).toBe(200);
  await give('three');
  expect((await read()).display).toEqual(none);
});

test('absent/foreign token, cross-site, non-JSON, missing page and conflicts', async () => {
  expect((await post(none, '')).status).toBe(403);
  expect((await post(none, 'wrong')).status).toBe(403);
  expect((await post(none, ownerToken, { origin: 'https://other.invalid' })).status).toBe(403);
  expect((await post(none, ownerToken, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect((await post(none, ownerToken, { 'content-type': 'text/plain' })).status).toBe(400);
  expect((await post(none, ownerToken, {}, 'zzzzzzz')).status).toBe(404);
  const save = vi.spyOn(getRepo(), 'setDisplay').mockResolvedValueOnce(false);
  expect((await post(none)).status).toBe(409);
  save.mockRestore();
  expect((await read()).display).toBeNull();
});

test('only unique visible gifts on this page may be featured, at most four, including the main hat', async () => {
  const other = await createPage({ name: 'Bo', avatar: jpeg, device: 'other', locale: 'en' });
  const foreign = other.page.gifts[0]!.id;
  const a = await give('a'), b = await give('b'), c = await give('c'), d = await give('d');
  const choice = { main: a, featured: [d, a, own, c], fit: null };
  expect((await post(choice)).status).toBe(200);
  for (const featured of [[a, a], [foreign], [own, a, b, c, d], [null], ['bad-id']]) {
    expect((await post({ ...none, featured })).status).toBe(400);
  }
  expect((await post({ ...none, main: foreign })).status).toBe(400);
  await removeGift({ slug, giftId: c, ownerToken });
  expect((await post(choice)).status).toBe(400);
  expect((await post({ ...none, main: c })).status).toBe(400);
  expect((await read()).display).toEqual({ ...choice, featured: [d, a, own] });
  await removeGift({ slug, giftId: a, ownerToken });
  expect((await read()).display).toBeNull();
});

test('starter skins are optional, share the self gift and do not award gifts or points', async () => {
  for (const starter of ['classic', 'cat', 'night', 'deer', 'melon']) {
    const display = { main: own, featured: [own], fit: null, starter };
    expect((await post(display)).status).toBe(200);
    expect(await read()).toMatchObject({ giftCount: 0, score: 0, gifts: [{ id: own }], display });
  }
  for (const starter of [null, 'unknown', { id: 'cat' }]) {
    expect((await post({ ...none, starter })).status).toBe(400);
  }
  expect((await post(none)).status).toBe(200);
  expect((await read()).display).toEqual(none);
});

test('fit limits are inclusive and unknown data is never saved', async () => {
  const choice = { ...none, fit: { mode: 'patch', x: 1, y: 0, w: 0.15, tilt: 1.3, zoom: 1, dx: 1.5, dy: -1.5 } };
  expect((await post(choice)).status).toBe(200);
  for (const body of [null, [], {}, { main: null, featured: [] }, { ...none, note: 'extra' }, { ...none, fit: {} }]) {
    expect((await post(body)).status).toBe(400);
  }
  for (const invalid of [{ mode: 'other' }, { x: -0.01 }, { y: 1.01 }, { w: 0.14 }, { w: 1.56 }, { tilt: 1.31 },
    { zoom: 0.99 }, { zoom: 4.01 }, { dx: -1.51 }, { dy: 1.51 }, { x: '1' }, { y: null }, { debug: true }]) {
    expect((await post({ ...none, fit: { ...fit, ...invalid } })).status).toBe(400);
  }
  expect((await read()).display).toEqual(choice);
});
