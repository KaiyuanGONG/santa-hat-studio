import sharp from 'sharp';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { setAIForTests } from '@/server/ai';
import { TRIES_PER_PAGE } from '@/shared/limits';
import { createGift } from '@/server/gifts';
import { createPage } from '@/server/pages';
import { rollRarity } from '@/server/rarity';
import { getRepo, resetMemoryRepo } from '@/server/repo';
import { resetMemoryStorage } from '@/server/storage';
import { GET } from '../jobs/[id]/route';
import { POST } from './route';
import { POST as prepare } from './prepare/route';

const queued: Promise<void>[] = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (f: () => unknown) => { queued.push(Promise.resolve().then(f) as Promise<void>); },
}));

let jpeg: Buffer;
let slug: string;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});
beforeEach(async () => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
  queued.length = 0;
  slug = (await createPage({ name: 'Mia', avatar: jpeg, device: 'owner', locale: 'en' })).page.slug;
});

const post = (fields: Record<string, string | Blob>, cookie?: string, headers: Record<string, string> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return POST(new Request('http://x/api/hats', { method: 'POST', body: fd, headers: { ...(cookie ? { cookie } : {}), ...headers } }));
};
const tries = () => getRepo().countEvents({ kind: 'try', sinceMs: 60_000 });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';')[0]!;

test('word hat → 200, job polls to done on the same device, 404 on another', async () => {
  const res = await post({ slug, type: 'word', word: '暴富' });
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  const body = await res.json();
  expect(body).toMatchObject({ hat: { status: 'pending', spec: { id: 'gold' } }, triesLeft: TRIES_PER_PAGE - 1 });
  const cookie = cookieOf(res);
  await Promise.all(queued);

  const job = await GET(new Request('http://x', { headers: { cookie } }), ctx(body.jobId));
  expect(job.status).toBe(200);
  expect(job.headers.get('cache-control')).toBe('no-store');
  expect(await job.json()).toMatchObject({ status: 'done', hat: { status: 'ready' } });

  const other = await GET(new Request('http://x'), ctx(body.jobId));
  expect(other.status).toBe(404);
  expect(await other.json()).toEqual({ error: 'not_found' });
});

test('avatar upload and preset work', async () => {
  const a = await post({ slug, type: 'avatar', avatar: new File([jpeg as BlobPart], 'a.jpg', { type: 'image/jpeg' }) });
  expect(a.status).toBe(200);
  expect((await a.json()).hat.spec.from).toBe('你的头像');
  const p = await post({ slug, type: 'preset', preset: 'classic' });
  expect(await p.json()).toMatchObject({ jobId: null, hat: { status: 'ready' } });
  await Promise.all(queued);
});

test('the same picture from another device is a copy of the ready hat (no job); a rarity field from a visitor is ignored', async () => {
  const file = () => new File([jpeg as BlobPart], 'a.jpg', { type: 'image/jpeg' });
  const first = await post({ slug, type: 'avatar', avatar: file(), rarity: 'UR' });
  const a = await first.json();
  await Promise.all(queued);
  const copy = await (await post({ slug, type: 'avatar', avatar: file(), fresh: '1' })).json();
  expect(copy).toMatchObject({ jobId: null, triesLeft: TRIES_PER_PAGE - 1, hat: { status: 'ready', source: 'avatar' } });
  expect(copy.hat.id).not.toBe(a.hat.id);
  const row = (await getRepo().getHat(a.hat.id))!;
  const second = (await getRepo().getHat(copy.hat.id))!;
  expect(second.deviceId).not.toBe(row.deviceId);
  expect(second.imageKey).toBe(row.imageKey);
  expect(a.hat.rarity).toBe(rollRarity('avatar', row.sourceHash, row.deviceId));
  expect(copy.hat.rarity).toBe(rollRarity('avatar', row.sourceHash, second.deviceId));
});

test('after a gift on the page the device is answered already_gave (409)', async () => {
  const first = await post({ slug, type: 'preset', preset: 'classic' });
  const cookie = cookieOf(first);
  const { hat } = await first.json();
  const { getDevice } = await import('@/server/device');
  await createGift({ slug, hatId: hat.id, giverName: '', message: '', device: getDevice(new Request('http://x', { headers: { cookie } })).id, ipHash: 'i' });
  const again = await post({ slug, type: 'preset', preset: 'shiba' }, cookie);
  expect(again.status).toBe(409);
  expect(await again.json()).toEqual({ error: 'already_gave' });
});

test('malformed requests → 400, unknown page → 404, oversized upload → bad_image', async () => {
  const notForm = await POST(new Request('http://x/api/hats', { method: 'POST', body: 'hi' }));
  expect(notForm.status).toBe(400);
  const bad: Record<string, string>[] = [{ type: 'word', word: 'a' }, { slug, type: 'nope' }, { slug, type: 'word' }, { slug, type: 'preset' }, { slug, type: 'avatar', avatar: 'str' }];
  for (const f of bad) {
    const r = await post(f);
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'bad_input' });
  }
  expect((await post({ slug: 'nope234', type: 'word', word: 'a' })).status).toBe(404);
  const overlong: Record<string, string>[] = [{ slug: 'x'.repeat(201), type: 'word', word: 'a' }, { slug, type: 'word', word: 'a'.repeat(201) }, { slug, type: 'preset', preset: 'p'.repeat(201) }];
  for (const f of overlong) {
    const r = await post(f);
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'bad_input' });
  }
  const big = await post({ slug, type: 'avatar', avatar: new Blob([new Uint8Array(8_000_001)]) });
  expect(big.status).toBe(400);
  expect(await big.json()).toEqual({ error: 'bad_image' });
  expect((await GET(new Request('http://x'), ctx('zzz'))).status).toBe(404);
});

test('a cross-site request is refused 403 before any work (no try taken, no cookie)', async () => {
  for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { origin: 'https://evil.example' }, { 'sec-fetch-site': 'same-site', origin: 'http://x' }] as Record<string, string>[]) {
    const r = await post({ slug, type: 'word', word: 'csrf' }, undefined, headers);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: 'forbidden' });
    expect(r.headers.get('set-cookie')).toBeNull();
  }
  expect(await tries()).toBe(0);
});

test('same-origin and header-less (non-browser) requests are accepted', async () => {
  expect((await post({ slug, type: 'preset', preset: 'classic' }, undefined, { 'sec-fetch-site': 'same-origin', origin: 'http://x' })).status).toBe(200);
  expect((await post({ slug, type: 'preset', preset: 'classic' })).status).toBe(200);
  expect(await tries()).toBe(2);
});

test('url-encoded and text/plain bodies (what a plain HTML form sends) are refused 400', async () => {
  const urlencoded = await POST(new Request('http://x/api/hats', { method: 'POST', body: new URLSearchParams({ slug, type: 'word', word: 'csrf' }) }));
  expect(urlencoded.status).toBe(400);
  expect(await urlencoded.json()).toEqual({ error: 'bad_input' });
  const plain = await POST(new Request('http://x/api/hats', { method: 'POST', body: `slug=${slug}`, headers: { 'content-type': 'text/plain' } }));
  expect(plain.status).toBe(400);
  expect(await tries()).toBe(0);
});

test('a prepared receipt survives a lost upload response and replay without a second try', async () => {
  const started = prepare(new Request('http://x/api/hats/prepare', { method: 'POST' }));
  const cookie = cookieOf(started);
  const { jobId } = await started.json();
  const input = { slug, type: 'word', word: 'Aurora', jobId };
  expect(await tries()).toBe(0);
  expect((await post(input)).status).toBe(400); // cookies disabled
  expect((await post({ ...input, jobId: 'invalid' }, cookie)).status).toBe(400);
  expect(await tries()).toBe(0);
  const lost = await post(input, cookie);
  expect(lost.status).toBe(200);
  await Promise.all(queued);
  const found = await GET(new Request('http://x', { headers: { cookie } }), ctx(jobId));
  expect(await found.json()).toMatchObject({ status: 'done' });
  expect(await (await post(input, cookie)).json()).toMatchObject({ jobId, triesLeft: TRIES_PER_PAGE - 1 });
  const other = cookieOf(prepare(new Request('http://x/api/hats/prepare', { method: 'POST' })));
  expect((await post(input, other)).status).toBe(404);
  expect(queued).toHaveLength(1);
  expect(await tries()).toBe(1);
});
