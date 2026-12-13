import sharp from 'sharp';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { setAIForTests } from '@/server/ai';
import { getRepo, resetMemoryRepo } from '@/server/repo';
import { resetMemoryStorage } from '@/server/storage';
import { maxDuration, POST } from './route';
import { DELETE, GET } from './[slug]/route';
import { POST as HATS } from '../hats/route';
import { getDevice } from '@/server/device';
import { createGift } from '@/server/gifts';

let jpeg: Buffer;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});
// The hats route schedules its job with `after`, which only works inside a request: run nothing here.
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }));

beforeEach(() => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
});

const ctx = (slug: string) => ({ params: Promise.resolve({ slug }) });
const post = (bytes: Uint8Array, name = 'Mia', headers: Record<string, string> = {}, extra: Record<string, string> = {}) => {
  const fd = new FormData();
  fd.set('name', name);
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  fd.set('avatar', new File([bytes as BlobPart], 'a.jpg', { type: 'image/jpeg' }));
  return POST(new Request('http://x/api/pages', { method: 'POST', body: fd, headers }));
};
const pageTries = () => getRepo().countEvents({ kind: 'page_try', sinceMs: 60_000 });

test('POST multipart → 201, sets device cookie; GET unknown → 404; oversized upload → 400', async () => {
  const res = await post(jpeg);
  expect(res.status).toBe(201);
  expect(res.headers.get('set-cookie')).toMatch(/^did=/);
  expect(res.headers.get('cache-control')).toBe('no-store');
  const body = await res.json();
  expect(body.page).toMatchObject({ name: 'Mia', giftCount: 0, score: 0, percentile: null });
  expect(body.page.gifts).toHaveLength(1);
  expect(body.page.gifts[0]).toMatchObject({ self: true, hat: { spec: { id: 'classic' } } });
  expect(body.page.worn).toEqual([body.page.gifts[0].id]);
  expect(typeof body.ownerToken).toBe('string');

  const missing = await GET(new Request('http://x/api/pages/nope'), ctx('nope'));
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: 'not_found' });
  expect(missing.headers.get('cache-control')).toBe('no-store');

  const big = await post(new Uint8Array(8_000_001));
  expect(big.status).toBe(400);
  expect(await big.json()).toEqual({ error: 'bad_image' });
});

test('POST without multipart or fields → bad_input 400', async () => {
  const notForm = await POST(new Request('http://x/api/pages', { method: 'POST', body: 'hi' }));
  expect(notForm.status).toBe(400);
  expect(await notForm.json()).toEqual({ error: 'bad_input' });
  const fd = new FormData();
  fd.set('name', 'Mia');
  const noFile = await POST(new Request('http://x/api/pages', { method: 'POST', body: fd }));
  expect(noFile.status).toBe(400);
  expect(await noFile.json()).toEqual({ error: 'bad_input' });
});

test('an overlong name or locale is refused before any work', async () => {
  const long = await post(jpeg, 'n'.repeat(201));
  expect(long.status).toBe(400);
  expect(await long.json()).toEqual({ error: 'bad_input' });
  const fd = new FormData();
  fd.set('name', 'Mia'); fd.set('locale', 'l'.repeat(201)); fd.set('avatar', new File([jpeg as BlobPart], 'a.jpg', { type: 'image/jpeg' }));
  expect((await POST(new Request('http://x/api/pages', { method: 'POST', body: fd }))).status).toBe(400);
  expect((await post(jpeg, 'n'.repeat(200))).status).toBe(201);
});

test('page creation may run for 30 s', () => {
  expect(maxDuration).toBe(30);
});

test('GET returns the page; DELETE needs the owner token', async () => {
  const { page, ownerToken } = await (await post(jpeg)).json();
  const got = await GET(new Request('http://x'), ctx(page.slug));
  expect(got.status).toBe(200);
  expect((await got.json()).slug).toBe(page.slug);

  const none = await DELETE(new Request('http://x', { method: 'DELETE' }), ctx(page.slug));
  expect(none.status).toBe(403);
  expect(await none.json()).toEqual({ error: 'forbidden' });
  const wrong = await DELETE(new Request('http://x', { method: 'DELETE', headers: { 'x-owner-token': 'wrong' } }), ctx(page.slug));
  expect(wrong.status).toBe(403);

  const ok = await DELETE(new Request('http://x', { method: 'DELETE', headers: { 'x-owner-token': ownerToken } }), ctx(page.slug));
  expect(ok.status).toBe(204);
  expect(await ok.text()).toBe('');
  expect((await GET(new Request('http://x'), ctx(page.slug))).status).toBe(404);
});

test('POST: cross-site refused 403 before any work; same-origin and header-less accepted; url-encoded refused', async () => {
  for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { origin: 'https://evil.example' }] as Record<string, string>[]) {
    const r = await post(jpeg, 'Mia', headers);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: 'forbidden' });
  }
  expect(await pageTries()).toBe(0);
  expect((await post(jpeg, 'Mia', { 'sec-fetch-site': 'same-origin', origin: 'http://x' })).status).toBe(201);
  expect((await post(jpeg)).status).toBe(201);
  const form = await POST(new Request('http://x/api/pages', { method: 'POST', body: new URLSearchParams({ name: 'Mia', avatar: 'x' }) }));
  expect(form.status).toBe(400);
  expect(await pageTries()).toBe(2);
});

test('DELETE: cross-site refused 403 even with the right token; same-origin accepted', async () => {
  const { page, ownerToken } = await (await post(jpeg)).json();
  const del = (headers: Record<string, string>) => DELETE(new Request('http://x', { method: 'DELETE', headers: { 'x-owner-token': ownerToken, ...headers } }), ctx(page.slug));
  expect((await del({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect((await del({ origin: 'https://evil.example' })).status).toBe(403);
  expect((await GET(new Request('http://x'), ctx(page.slug))).status).toBe(200);
  expect((await del({ 'sec-fetch-site': 'same-origin', origin: 'http://x' })).status).toBe(204);
  expect((await GET(new Request('http://x'), ctx(page.slug))).status).toBe(404);
});

test('POST stores a well-formed ref and ignores a malformed one', async () => {
  const made = await (await post(jpeg)).json();
  const withRef = await (await post(jpeg, 'Leo', {}, { ref: made.page.slug })).json();
  expect((await getRepo().getPageBySlug(withRef.page.slug))!.ref).toBe(made.page.slug);
  const bad = await post(jpeg, 'Leo', {}, { ref: 'not a slug' });
  expect(bad.status).toBe(201);
  expect((await getRepo().getPageBySlug((await bad.json()).page.slug))!.ref).toBeNull();
});

test('GET reads the device cookie without ever setting one, and reports what this device may do', async () => {
  const created = await post(jpeg);
  const { page } = await created.json();
  const anon = await GET(new Request('http://x'), ctx(page.slug));
  expect(anon.headers.get('set-cookie')).toBeNull();
  expect((await anon.json()).viewer).toEqual({ gave: null, triesLeft: 3, admin: false });
  const forged = await GET(new Request('http://x', { headers: { cookie: 'did=11111111-1111-4111-8111-111111111111.AAAA' } }), ctx(page.slug));
  expect(forged.headers.get('set-cookie')).toBeNull();
  expect((await forged.json()).viewer).toEqual({ gave: null, triesLeft: 3, admin: false });

  // a friend's device: one AI try spent, then the gift
  const fd = new FormData();
  fd.set('slug', page.slug); fd.set('type', 'word'); fd.set('word', '暴富');
  const made = await HATS(new Request('http://x/api/hats', { method: 'POST', body: fd }));
  const cookie = made.headers.get('set-cookie')!.split(';')[0]!;
  const { hat } = await made.json();
  const device = getDevice(new Request('http://x', { headers: { cookie } })).id;
  const gift = await createGift({ slug: page.slug, hatId: hat.id, giverName: '', message: '', device, ipHash: 'i' });
  const mine = await GET(new Request('http://x', { headers: { cookie } }), ctx(page.slug));
  expect(mine.headers.get('set-cookie')).toBeNull();
  expect((await mine.json()).viewer).toEqual({ gave: gift.id, triesLeft: 2, admin: false });
});
