import sharp from 'sharp';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { setAIForTests } from '@/server/ai';
import { makeHat } from '@/server/hats';
import { createGift } from '@/server/gifts';
import { createPage } from '@/server/pages';
import { resetMemoryRepo } from '@/server/repo';
import { resetMemoryStorage } from '@/server/storage';
import { GET } from './[slug]/route';
import { POST } from './[slug]/gifts/route';
import { DELETE } from './[slug]/gifts/[giftId]/route';

let jpeg: Buffer;
let slug: string;
let ownerToken: string;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});
beforeEach(async () => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
  ({ page: { slug }, ownerToken } = await createPage({ name: 'Mia', avatar: jpeg, device: 'owner', locale: 'en' }));
});

const ctx = () => ({ params: Promise.resolve({ slug }) });
const JSON_TYPE = { 'content-type': 'application/json' };
const post = (body: string, cookie?: string, headers: Record<string, string> = JSON_TYPE) =>
  POST(new Request(`http://x/api/pages/${slug}/gifts`, { method: 'POST', body, headers: { ...(cookie ? { cookie } : {}), ...headers } }), ctx());
const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';')[0]!;

// The device cookie is issued by the first response, so the hat is made through a route call of the same device.
async function hatForCookie(): Promise<{ hatId: string; cookie: string }> {
  const probe = await post('{}');
  const cookie = cookieOf(probe);
  const { getDevice } = await import('@/server/device');
  const device = getDevice(new Request('http://x', { headers: { cookie } }));
  const hat = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: device.id, ipHash: 'i' })).hat;
  return { hatId: hat.id, cookie };
}

test('201 then 200 for the same hat, and the page lists the gift', async () => {
  const { hatId, cookie } = await hatForCookie();
  const body = JSON.stringify({ hatId, giverName: 'Bo', message: 'hi' });
  const a = await post(body, cookie);
  expect(a.status).toBe(201);
  expect(a.headers.get('cache-control')).toBe('no-store');
  const gift = await a.json();
  expect(gift).toMatchObject({ giverName: 'Bo', message: 'hi', hat: { id: hatId } });
  const b = await post(body, cookie);
  expect(b.status).toBe(200);
  expect((await b.json()).id).toBe(gift.id);
  const page = await (await GET(new Request('http://x'), ctx())).json();
  expect(page.gifts.filter((g: { self: boolean }) => !g.self).map((g: { id: string }) => g.id)).toEqual([gift.id]);
  expect(page.score).toBe(1);
});

test('bad JSON, wrong types, unknown hat, other device, unknown page', async () => {
  const { hatId, cookie } = await hatForCookie();
  for (const bad of ['not json', 'null', '[]', '{}', JSON.stringify({ hatId, giverName: 5, message: '' }), JSON.stringify({ hatId, giverName: 'Bo' })]) {
    const r = await post(bad, cookie);
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'bad_input' });
  }
  expect((await post(JSON.stringify({ hatId: crypto.randomUUID(), giverName: 'Bo', message: '' }), cookie)).status).toBe(404);
  expect((await post(JSON.stringify({ hatId, giverName: 'Bo', message: '' }))).status).toBe(403);
  const r = await POST(new Request('http://x', { method: 'POST', body: '{}', headers: JSON_TYPE }), { params: Promise.resolve({ slug: 'nope234' }) });
  expect(r.status).toBe(400);
});

test('an empty giver name is accepted and stored empty', async () => {
  const { hatId, cookie } = await hatForCookie();
  const r = await post(JSON.stringify({ hatId, giverName: '', message: '' }), cookie);
  expect(r.status).toBe(201);
  expect((await r.json()).giverName).toBe('');
});

test('overlong fields and bodies over 4 KB are refused before any work', async () => {
  const { hatId, cookie } = await hatForCookie();
  for (const bad of [
    { hatId, giverName: 'n'.repeat(201), message: '' },
    { hatId, giverName: 'Bo', message: 'm'.repeat(201) },
    { hatId: 'h'.repeat(201), giverName: 'Bo', message: '' },
    { hatId, giverName: 'Bo', message: '', pad: 'x'.repeat(5000) },
  ]) {
    const r = await post(JSON.stringify(bad), cookie);
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'bad_input' });
  }
  expect((await post(JSON.stringify({ hatId, giverName: 'n'.repeat(200), message: 'm'.repeat(200) }), cookie)).status).toBe(201);
});

const del = (giftId: string, token?: string, pageSlug = slug, headers: Record<string, string> = {}) =>
  DELETE(new Request(`http://x/api/pages/${pageSlug}/gifts/${giftId}`, { method: 'DELETE', headers: { ...(token ? { 'x-owner-token': token } : {}), ...headers } }),
    { params: Promise.resolve({ slug: pageSlug, giftId }) });

test('DELETE with the owner token takes the hat off at once; wrong or missing token is forbidden; unknown gift not found', async () => {
  const hat = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'giver', ipHash: 'i' })).hat;
  const gift = await createGift({ slug, hatId: hat.id, giverName: 'Bo', message: '', device: 'giver', ipHash: 'i' });
  const none = await del(gift.id);
  expect(none.status).toBe(403);
  expect(await none.json()).toEqual({ error: 'forbidden' });
  expect((await del(gift.id, 'wrong')).status).toBe(403);
  const unknown = await del(crypto.randomUUID(), ownerToken);
  expect(unknown.status).toBe(404);
  expect(await unknown.json()).toEqual({ error: 'not_found' });
  const ok = await del(gift.id, ownerToken);
  expect(ok.status).toBe(204);
  expect(ok.headers.get('cache-control')).toBe('no-store');
  const page = await (await GET(new Request('http://x'), ctx())).json();
  expect(page.gifts.map((g: { self: boolean }) => g.self)).toEqual([true]);
  expect(page.giftCount).toBe(0);
});

test('DELETE of another page\'s gift is not found, even with that other page\'s token', async () => {
  const other = await createPage({ name: 'Leo', avatar: jpeg, device: 'owner2', locale: 'en' });
  const hat = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'giver', ipHash: 'i' })).hat;
  const gift = await createGift({ slug, hatId: hat.id, giverName: 'Bo', message: '', device: 'giver', ipHash: 'i' });
  expect((await del(gift.id, other.ownerToken, other.page.slug)).status).toBe(404);
  expect((await del(gift.id, other.ownerToken)).status).toBe(403);
  vi.restoreAllMocks();
});

test('POST: cross-site refused 403 before any work; same-origin and header-less accepted', async () => {
  const { hatId, cookie } = await hatForCookie();
  const body = JSON.stringify({ hatId, giverName: 'Bo', message: '' });
  for (const headers of [{ ...JSON_TYPE, 'sec-fetch-site': 'cross-site' }, { ...JSON_TYPE, origin: 'https://evil.example' }]) {
    const r = await post(body, cookie, headers);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: 'forbidden' });
  }
  expect((await (await GET(new Request('http://x'), ctx())).json()).giftCount).toBe(0);
  expect((await post(body, cookie, { ...JSON_TYPE, 'sec-fetch-site': 'same-origin', origin: 'http://x' })).status).toBe(201);
  expect((await post(body, cookie)).status).toBe(200);
});

test('POST: a body that is not declared application/json is refused 400, even when it is JSON', async () => {
  const { hatId, cookie } = await hatForCookie();
  const body = JSON.stringify({ hatId, giverName: 'Bo', message: '' });
  for (const headers of [{ 'content-type': 'text/plain' }, { 'content-type': 'application/x-www-form-urlencoded' }, {}] as Record<string, string>[]) {
    const r = await post(body, cookie, headers);
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'bad_input' });
  }
  expect((await (await GET(new Request('http://x'), ctx())).json()).giftCount).toBe(0);
});

test('DELETE: cross-site refused 403 even with the owner token; same-origin accepted', async () => {
  const hat = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'giver', ipHash: 'i' })).hat;
  const gift = await createGift({ slug, hatId: hat.id, giverName: 'Bo', message: '', device: 'giver', ipHash: 'i' });
  expect((await del(gift.id, ownerToken, slug, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect((await del(gift.id, ownerToken, slug, { origin: 'https://evil.example' })).status).toBe(403);
  expect((await (await GET(new Request('http://x'), ctx())).json()).giftCount).toBe(1);
  expect((await del(gift.id, ownerToken, slug, { 'sec-fetch-site': 'same-origin', origin: 'http://x' })).status).toBe(204);
});

test('a second hat from the same device is refused already_gave (409)', async () => {
  const { hatId, cookie } = await hatForCookie();
  expect((await post(JSON.stringify({ hatId, giverName: 'Bo', message: '' }), cookie)).status).toBe(201);
  const { getDevice } = await import('@/server/device');
  const { getRepo } = await import('@/server/repo');
  const device = getDevice(new Request('http://x', { headers: { cookie } })).id;
  const spec = (await getRepo().getHat(hatId))!.spec;
  const other = await getRepo().createHat({ kind: 'kit', source: 'preset', sourceHash: 'preset:classic', deviceId: device, spec, imageKey: null, image: null, status: 'ready', rarity: 'N' });
  const r = await post(JSON.stringify({ hatId: other.id, giverName: 'Bo', message: '' }), cookie);
  expect(r.status).toBe(409);
  expect(await r.json()).toEqual({ error: 'already_gave' });
});
