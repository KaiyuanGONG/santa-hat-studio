import sharp from 'sharp';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { IP_OWNER_TRIES_PER_HOUR } from '@/shared/limits';
import { setAIForTests } from '@/server/ai';
import { createPage } from '@/server/pages';
import { getRepo, resetMemoryRepo } from '@/server/repo';
import { resetMemoryStorage } from '@/server/storage';
import { POST } from './[slug]/owner/route';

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

const verify = (token: string | null, s = slug, headers: Record<string, string> = {}) =>
  POST(new Request(`http://x/api/pages/${s}/owner`, { method: 'POST', headers: { ...(token ? { 'x-owner-token': token } : {}), ...headers } }), { params: Promise.resolve({ slug: s }) });
const tries = () => getRepo().countEvents({ kind: 'owner_try', sinceMs: 60_000 });

test('the right token → 204; a wrong, missing or other page\'s token, or an unknown page → forbidden 403', async () => {
  const ok = await verify(ownerToken);
  expect(ok.status).toBe(204);
  expect(ok.headers.get('cache-control')).toBe('no-store');
  const other = await createPage({ name: 'Leo', avatar: jpeg, device: 'owner2', locale: 'en' });
  for (const [token, s] of [['wrong', slug], [null, slug], [other.ownerToken, slug], [ownerToken, 'zzzzzzz'], [ownerToken, 'not a slug']] as const) {
    const res = await verify(token, s);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'forbidden' });
  }
  expect(await tries()).toBe(6);
});

test('IP_OWNER_TRIES_PER_HOUR (30) checks per network per hour, then 429', async () => {
  expect(IP_OWNER_TRIES_PER_HOUR).toBe(30);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (let i = 0; i < IP_OWNER_TRIES_PER_HOUR; i++) expect((await verify('wrong')).status).toBe(403);
  const res = await verify(ownerToken);
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ error: 'rate_limited' });
  expect(warn).toHaveBeenCalledWith('rate limited', expect.objectContaining({ rule: 'ip_owner' }));
  warn.mockRestore();
});

test('a cross-site request is refused 403 before an attempt is taken', async () => {
  expect((await verify(ownerToken, slug, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect((await verify(ownerToken, slug, { origin: 'https://evil.example' })).status).toBe(403);
  expect(await tries()).toBe(0);
  expect((await verify(ownerToken, slug, { 'sec-fetch-site': 'same-origin' })).status).toBe(204);
});
