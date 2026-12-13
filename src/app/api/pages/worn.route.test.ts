import sharp from 'sharp';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import { setAIForTests } from '@/server/ai';
import { createGift, removeGift } from '@/server/gifts';
import { makeHat } from '@/server/hats';
import { createPage } from '@/server/pages';
import { resetMemoryRepo } from '@/server/repo';
import { resetMemoryStorage } from '@/server/storage';
import { GET } from './[slug]/route';
import { PUT } from './[slug]/worn/route';

let jpeg: Buffer;
let slug: string;
let ownerToken: string;
let selfId: string;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});
beforeEach(async () => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
  const made = await createPage({ name: 'Mia', avatar: jpeg, device: 'owner', locale: 'en' });
  ({ page: { slug }, ownerToken } = made);
  selfId = made.page.gifts[0]!.id;
});

const ctx = (s = slug) => ({ params: Promise.resolve({ slug: s }) });
const JSON_TYPE = { 'content-type': 'application/json' };
const put = (worn: unknown, token: string | null = ownerToken, headers: Record<string, string> = JSON_TYPE, s = slug) =>
  PUT(new Request(`http://x/api/pages/${s}/worn`, { method: 'PUT', body: JSON.stringify({ worn }), headers: { ...(token ? { 'x-owner-token': token } : {}), ...headers } }), ctx(s));
const read = async (s = slug) => (await GET(new Request('http://x'), ctx(s))).json();

/** One friend gift per giver device (one gift each), oldest first. */
async function gifts(n: number, s = slug): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const device = `giver-${s}-${i}`;
    const hat = (await makeHat({ slug: s, source: { type: 'preset', id: 'classic' }, device, ipHash: 'i' })).hat;
    ids.push((await createGift({ slug: s, hatId: hat.id, giverName: 'Bo', message: '', device, ipHash: 'i' })).id);
  }
  return ids;
}

test('a valid order → 200 { worn }, and GET shows that order (bottom → top)', async () => {
  const [a, , c] = await gifts(3);
  const res = await put([c, selfId, a]);
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ worn: [c, selfId, a] });
  expect((await read()).worn).toEqual([c, selfId, a]);
});

test('duplicates are removed first, keeping the first place of each id; the limit counts the distinct ids', async () => {
  const [a, b] = await gifts(2);
  const res = await put([b, a, b, a]);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ worn: [b, a] });
  expect((await read()).worn).toEqual([b, a]);
  const same = await put([a, a, a, a]);
  expect(same.status).toBe(200);
  expect(await same.json()).toEqual({ worn: [a] });
  expect((await read()).worn).toEqual([a]);
});

test('four distinct visible gifts of this page (one more than MAX_WORN) → bad_input 400, and nothing changes', async () => {
  const [a, b, c] = await gifts(3);
  const res = await put([selfId, a, b, c]);
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'bad_input' });
  expect((await read()).worn).toEqual([a, b, c]);
});

test('an empty list means wear nothing: stored as such and the page shows no worn hats', async () => {
  await gifts(2);
  expect((await read()).worn).toHaveLength(3);   // the default: the three newest
  const res = await put([]);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ worn: [] });
  expect((await read()).worn).toEqual([]);
});

test('4 ids, a foreign gift, a hidden gift, an unknown id or a malformed body → bad_input 400, and nothing changes', async () => {
  const [a, b, c] = await gifts(3);
  const other = await createPage({ name: 'Leo', avatar: jpeg, device: 'owner2', locale: 'en' });
  const [foreign] = await gifts(1, other.page.slug);
  await removeGift({ slug, giftId: c!, ownerToken });
  for (const bad of [[a, b, selfId, c], [a, b, selfId, 'x'], [a, foreign], [c], [crypto.randomUUID()], 'a', null, [5], ['x'.repeat(201)]]) {
    const res = await put(bad);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'bad_input' });
  }
  const noField = await PUT(new Request('http://x', { method: 'PUT', body: '{}', headers: { ...JSON_TYPE, 'x-owner-token': ownerToken } }), ctx());
  expect(noField.status).toBe(400);
  expect((await read()).worn).toEqual([selfId, a, b]);
});

test('a wrong or missing token → forbidden 403; an unknown page → 404', async () => {
  const [a] = await gifts(1);
  for (const token of ['wrong', null]) {
    const res = await put([a], token);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'forbidden' });
  }
  const other = await createPage({ name: 'Leo', avatar: jpeg, device: 'owner2', locale: 'en' });
  expect((await put([a], other.ownerToken)).status).toBe(403);
  expect((await put([], ownerToken, JSON_TYPE, 'zzzzzzz')).status).toBe(404);
  expect((await read()).worn).toEqual([selfId, a]);
});

test('cross-site and non-JSON requests are refused before any work', async () => {
  const [a] = await gifts(1);
  expect((await put([a], ownerToken, { ...JSON_TYPE, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect((await put([a], ownerToken, { 'content-type': 'text/plain' })).status).toBe(400);
  expect((await put([a], ownerToken, { ...JSON_TYPE, 'sec-fetch-site': 'same-origin' })).status).toBe(200);
});
