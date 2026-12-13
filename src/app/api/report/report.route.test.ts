import sharp from 'sharp';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { setAIForTests } from '@/server/ai';
import { createGift } from '@/server/gifts';
import { makeHat } from '@/server/hats';
import { createPage } from '@/server/pages';
import { getRepo, resetMemoryRepo } from '@/server/repo';
import { resetMemoryStorage } from '@/server/storage';
import { IP_REPORTS_PER_HOUR } from '@/shared/limits';
import { GET } from '../pages/[slug]/route';
import { POST } from './route';

let jpeg: Buffer;
let slug: string;
let giftId: string;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});
beforeEach(async () => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
  slug = (await createPage({ name: 'Mia', avatar: jpeg, device: 'owner', locale: 'en' })).page.slug;
  const hat = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'giver', ipHash: 'i' })).hat;
  giftId = (await createGift({ slug, hatId: hat.id, giverName: 'Bo', message: '', device: 'giver', ipHash: 'i' })).id;
});

const JSON_TYPE = { 'content-type': 'application/json' };
const post = (body: string, cookie?: string, ip = '1.1.1.1', headers: Record<string, string> = JSON_TYPE) =>
  POST(new Request('http://x/api/report', { method: 'POST', body, headers: { 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}), ...headers } }));
const reports = () => getRepo().countEvents({ kind: 'report', sinceMs: 60_000 });
const visible = async () => (await (await GET(new Request('http://x'), { params: Promise.resolve({ slug }) })).json()).giftCount;

test('reports from any number of devices and networks never hide the gift; each is logged', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const first = await post(JSON.stringify({ giftId }));
  expect(first.status).toBe(200);
  expect(first.headers.get('cache-control')).toBe('no-store');
  expect(await first.json()).toEqual({ hidden: false });
  for (const ip of ['2.2.2.2', '3.3.3.3']) expect(await (await post(JSON.stringify({ giftId }), undefined, ip)).json()).toEqual({ hidden: false });
  expect(warn).toHaveBeenCalledTimes(3);
  expect(warn).toHaveBeenLastCalledWith('gift reported', expect.objectContaining({ gift: giftId, devices: 3, ips: 3 }));
  warn.mockRestore();
  expect(await visible()).toBe(1);
});

test('a cross-site report (the text/plain form trick, or any cross-site POST) is refused before any work', async () => {
  const body = JSON.stringify({ giftId });
  const textPlain = await post(body, undefined, '1.1.1.1', { 'content-type': 'text/plain' });
  expect(textPlain.status).toBe(400);
  expect(await textPlain.json()).toEqual({ error: 'bad_input' });
  for (const headers of [{ ...JSON_TYPE, 'sec-fetch-site': 'cross-site' }, { ...JSON_TYPE, origin: 'https://evil.example' }]) {
    const r = await post(body, undefined, '1.1.1.1', headers);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: 'forbidden' });
  }
  expect(await reports()).toBe(0);
});

test('same-origin and header-less reports are accepted', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect((await post(JSON.stringify({ giftId }), undefined, '1.1.1.1', { ...JSON_TYPE, 'sec-fetch-site': 'same-origin', origin: 'http://x' })).status).toBe(200);
  expect((await post(JSON.stringify({ giftId }))).status).toBe(200);
  expect(await reports()).toBe(2);
  warn.mockRestore();
});

test('bad JSON, wrong shape → 400; unknown gift → 404', async () => {
  for (const bad of ['nope', 'null', '{}', JSON.stringify({ giftId: 3 })]) {
    const r = await post(bad);
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'bad_input' });
  }
  expect((await post(JSON.stringify({ giftId: crypto.randomUUID() }))).status).toBe(404);
  const tooBig = await post(JSON.stringify({ giftId, pad: 'x'.repeat(5000) }));
  expect(tooBig.status).toBe(400);
  expect((await post(JSON.stringify({ giftId: 'g'.repeat(201) }))).status).toBe(400);
});

test('a page report records the target privately and never hides it', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const page = (await getRepo().getPageBySlug(slug))!;
    const first = await post(JSON.stringify({ slug }));
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(await first.json()).toEqual({ hidden: false });
    const cookie = first.headers.get('set-cookie')!.split(';')[0]!;
    expect((await post(JSON.stringify({ slug }), cookie, '2.2.2.2')).status).toBe(200);
    expect(warn).toHaveBeenLastCalledWith('page reported', { page: page.id, devices: 1, ips: 1 });
    expect((await post(JSON.stringify({ slug }), undefined, '3.3.3.3')).status).toBe(200);
    expect(warn).toHaveBeenLastCalledWith('page reported', { page: page.id, devices: 2, ips: 2 });
    expect(await visible()).toBe(1);
    await getRepo().erasePage(page.id, page.analysis);
    expect((await post(JSON.stringify({ slug }))).status).toBe(404);
  } finally {
    warn.mockRestore();
  }
});

test('page reports validate their single target and share the gift report IP cap', async () => {
  for (const bad of [{ slug, giftId }, { slug: 1 }, { slug: null }, { slug: 'x'.repeat(201) }]) {
    expect((await post(JSON.stringify(bad))).status).toBe(400);
  }
  const cross = await post(JSON.stringify({ slug }), undefined, '1.1.1.1', { ...JSON_TYPE, 'sec-fetch-site': 'cross-site' });
  expect(cross.status).toBe(403);
  expect(await reports()).toBe(0);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    for (let i = 0; i < IP_REPORTS_PER_HOUR - 1; i++) {
      expect((await post(JSON.stringify({ slug: 'not-a-page' }))).status).toBe(404);
    }
    expect((await post(JSON.stringify({ giftId }))).status).toBe(200);
    expect((await post(JSON.stringify({ slug }))).status).toBe(429);
    expect(await reports()).toBe(IP_REPORTS_PER_HOUR);
  } finally {
    warn.mockRestore();
  }
});
