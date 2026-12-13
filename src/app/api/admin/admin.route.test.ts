import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { IP_ADMIN_TRIES_PER_HOUR } from '@/shared/limits';
import { isAdmin } from '@/server/admin';
import { setAIForTests } from '@/server/ai';
import { resetEnvForTests } from '@/server/env';
import { createPage } from '@/server/pages';
import { getRepo, resetMemoryRepo } from '@/server/repo';
import { resetMemoryStorage } from '@/server/storage';
import { POST as HATS } from '../hats/route';
import { GET as PAGE } from '../pages/[slug]/route';
import { POST as GIFTS } from '../pages/[slug]/gifts/route';
import { POST } from './route';

vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: () => {},
}));

const KEY = 'operator-key-0123456789';
const withKey = (key: string | undefined) => {
  vi.stubEnv('ADMIN_KEY', key);
  resetEnvForTests();
};

let jpeg: Buffer;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});
beforeEach(() => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
  withKey(KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetEnvForTests();
});

const JSON_TYPE = { 'content-type': 'application/json' };
const login = (body: string, headers: Record<string, string> = JSON_TYPE) =>
  POST(new Request('http://x/api/admin', { method: 'POST', body, headers }));
const admCookie = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith('adm='));
const tries = () => getRepo().countEvents({ kind: 'admin_try', sinceMs: 60_000 });

test('a wrong key is 404 with no operator cookie', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const body of [JSON.stringify({ key: 'wrong-key-0123456789' }), JSON.stringify({ key: 5 }), '{}', 'not json']) {
    const res = await login(body);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(admCookie(res)).toBeUndefined();
  }
  expect(await tries()).toBe(4);
  expect(JSON.stringify([...warn.mock.calls, ...error.mock.calls])).not.toContain('wrong-key');
});

test('the right key → 204 and a cookie that isAdmin accepts; a forged cookie is rejected', async () => {
  const res = await login(JSON.stringify({ key: KEY }));
  expect(res.status).toBe(204);
  const set = admCookie(res)!;
  expect(set).toMatch(/HttpOnly; SameSite=Lax; Path=\/; Max-Age=2592000/);
  const cookie = set.split(';')[0]!;
  expect(isAdmin(new Request('http://x', { headers: { cookie } }))).toBe(true);
  expect(isAdmin(new Request('http://x', { headers: { cookie: cookie.slice(0, -2) + 'AA' } }))).toBe(false);
  expect(isAdmin(new Request('http://x', { headers: { cookie: 'adm=' + KEY } }))).toBe(false);
});

test('with ADMIN_KEY unset (or too short) the route is 404 for any key, and nothing is recorded', async () => {
  withKey(undefined);
  expect((await login(JSON.stringify({ key: KEY }))).status).toBe(404);
  expect((await login(JSON.stringify({ key: '' }))).status).toBe(404);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  withKey('too-short');
  expect((await login(JSON.stringify({ key: 'too-short' }))).status).toBe(404);
  expect(await tries()).toBe(0);
});

test('IP_ADMIN_TRIES_PER_HOUR (10) attempts per network per hour; over the cap even the right key is 404', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (let i = 0; i < IP_ADMIN_TRIES_PER_HOUR; i++) expect((await login(JSON.stringify({ key: 'wrong' }))).status).toBe(404);
  const res = await login(JSON.stringify({ key: KEY }));
  expect(res.status).toBe(404);
  expect(admCookie(res)).toBeUndefined();
  expect(await tries()).toBe(IP_ADMIN_TRIES_PER_HOUR);
});

test('cross-site and non-JSON requests are refused 404 (like every refusal here) before an attempt is taken', async () => {
  const refusals: Record<string, string>[] = [{ ...JSON_TYPE, 'sec-fetch-site': 'cross-site' }, { ...JSON_TYPE, origin: 'https://evil.example' }, { 'content-type': 'text/plain' }, {}];
  for (const headers of refusals) {
    const res = await login(JSON.stringify({ key: KEY }), headers);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(admCookie(res)).toBeUndefined();
  }
  expect(await tries()).toBe(0);
});

test('with or without a configured key, every refusal is the same 404 body', async () => {
  const answers = async () => {
    const out: string[] = [];
    for (const [body, headers] of [
      [JSON.stringify({ key: 'wrong' }), JSON_TYPE],
      ['not json', JSON_TYPE],
      [JSON.stringify({ key: KEY }), { ...JSON_TYPE, 'sec-fetch-site': 'cross-site' }],
      [JSON.stringify({ key: KEY }), { 'content-type': 'text/plain' }],
    ] as const) {
      const res = await login(body, headers);
      out.push(`${res.status} ${await res.text()}`);
    }
    return out;
  };
  const configured = await answers();
  withKey(undefined);
  expect(await answers()).toEqual(configured);
  expect(new Set(configured)).toEqual(new Set(['404 {"error":"not_found"}']));
});

test('the operator cookie reaches the page, hats and gifts routes', async () => {
  const cookie = admCookie(await login(JSON.stringify({ key: KEY })))!.split(';')[0]!;
  const { page } = await createPage({ name: 'Mia', avatar: jpeg, device: 'owner', locale: 'en' });
  const ctx = { params: Promise.resolve({ slug: page.slug }) };

  expect((await (await PAGE(new Request('http://x'), ctx)).json()).viewer.admin).toBe(false);
  expect((await (await PAGE(new Request('http://x', { headers: { cookie } }), ctx)).json()).viewer.admin).toBe(true);

  // the operator sets the tier (a visitor's rarity field is ignored: hats.route.test) and may give one page two gifts
  let cookies = cookie;
  const ids: string[] = [];
  for (const word of ['雪', '鹿']) {
    const fd = new FormData();
    fd.set('slug', page.slug); fd.set('type', 'word'); fd.set('word', word); fd.set('rarity', 'UR');
    const made = await HATS(new Request('http://x/api/hats', { method: 'POST', body: fd, headers: { cookie: cookies } }));
    expect(made.status).toBe(200);
    const device = made.headers.getSetCookie().find((c) => c.startsWith('did='));
    if (device) cookies = `${device.split(';')[0]!}; ${cookie}`;
    const { hat } = await made.json();
    expect(hat.rarity).toBe('UR');
    const body = JSON.stringify({ hatId: hat.id, giverName: '', message: '' });
    const gift = await GIFTS(new Request('http://x', { method: 'POST', headers: { ...JSON_TYPE, cookie: cookies }, body }), ctx);
    expect(gift.status).toBe(201);
    ids.push((await gift.json()).id);
  }
  expect(new Set(ids).size).toBe(2);
});
