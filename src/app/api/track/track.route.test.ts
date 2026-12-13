import sharp from 'sharp';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { IP_TRACK_PER_HOUR } from '@/shared/limits';
import { setAIForTests } from '@/server/ai';
import { getDevice } from '@/server/device';
import { createPage, findPage } from '@/server/pages';
import { getRepo, resetMemoryRepo } from '@/server/repo';
import { resetMemoryStorage } from '@/server/storage';
import { POST } from './route';

let jpeg: Buffer;
let slug: string;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});
beforeEach(async () => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
  slug = (await createPage({ name: 'Mia', avatar: jpeg, device: 'owner', locale: 'en' })).page.slug;
});

const JSON_TYPE = { 'content-type': 'application/json' };
const track = (body: unknown, headers: Record<string, string> = JSON_TYPE) =>
  POST(new Request('http://x/api/track', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }));
const count = (kind: string, pageId?: string) => getRepo().countEvents({ kind, pageId, sinceMs: 60_000 });

test('a valid event → 204 and one track event keyed by the page id, with the device and network', async () => {
  const res = await track({ kind: 'share', slug });
  expect(res.status).toBe(204);
  expect(res.headers.get('cache-control')).toBe('no-store');
  const page = (await findPage(slug))!;
  expect(await count('track:share', page.id)).toBe(1);
  expect(await count('track:share')).toBe(1);
  const device = res.headers.get('set-cookie')!.split(';')[0]!.split('=')[1]!.split('.')[0]!;
  expect(await getRepo().countEvents({ kind: 'track:share', deviceId: device, sinceMs: 60_000 })).toBe(1);
  for (const kind of ['save', 'card', 'want']) {
    expect((await track({ kind, slug })).status).toBe(204);
    expect(await count('track:' + kind, page.id)).toBe(1);
  }
});

test('an unknown kind or a malformed slug → bad_input 400 and nothing written', async () => {
  for (const bad of [{ kind: 'like', slug }, { kind: 'SHARE', slug }, { slug }, { kind: 'share', slug: 'not a slug' }, { kind: 'share' }, { kind: 'share', slug: 5 }, 'nope', '[]']) {
    const res = await track(bad);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'bad_input' });
  }
  for (const kind of ['share', 'like', 'SHARE']) expect(await count('track:' + kind)).toBe(0);
});

test('a well-formed slug with no page → 204 and nothing written', async () => {
  expect((await track({ kind: 'share', slug: 'zzzzzzz' })).status).toBe(204);
  expect(await count('track:share')).toBe(0);
});

test('cross-site and non-JSON requests are refused before anything is written', async () => {
  expect((await track({ kind: 'share', slug }, { ...JSON_TYPE, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect((await track({ kind: 'share', slug }, { ...JSON_TYPE, origin: 'https://evil.example' })).status).toBe(403);
  expect((await track({ kind: 'share', slug }, { 'content-type': 'text/plain' })).status).toBe(400);
  expect(await count('track:share')).toBe(0);
});

test(`IP_TRACK_PER_HOUR (${IP_TRACK_PER_HOUR}) events of one kind per network per hour, then 429; other kinds are counted apart`, async () => {
  expect(IP_TRACK_PER_HOUR).toBe(150);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const page = (await findPage(slug))!;
  // A request without x-forwarded-for: the route's network is the hash of 'local'.
  const ipHash = getDevice(new Request('http://x')).ipHash;
  for (let i = 0; i < IP_TRACK_PER_HOUR; i++) await getRepo().addEvent({ kind: 'track:save', ipHash, pageId: page.id });
  const res = await track({ kind: 'save', slug });
  expect(res.status).toBe(429);
  expect(await count('track:save')).toBe(IP_TRACK_PER_HOUR);
  expect(warn).toHaveBeenCalledWith('rate limited', expect.objectContaining({ rule: 'ip_track' }));
  // the cap is per kind: a share from the same network still counts
  expect((await track({ kind: 'share', slug })).status).toBe(204);
  expect(await count('track:share', page.id)).toBe(1);
  // another network is not affected
  expect((await track({ kind: 'save', slug }, { ...JSON_TYPE, 'x-forwarded-for': '203.0.113.9' })).status).toBe(204);
  warn.mockRestore();
});
