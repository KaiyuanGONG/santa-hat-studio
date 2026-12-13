import { beforeEach, describe, expect, test } from 'vitest';
import { getRepo, resetMemoryRepo } from '@/server/repo';
import { getStorage, resetMemoryStorage } from '@/server/storage';
import type { Analysis } from '@/shared/types';
import { GET } from './[...key]/route';

const call = (...key: string[]) =>
  GET(new Request(`http://x/img/${key.join('/')}`), { params: Promise.resolve({ key }) });
const hex64 = 'ab'.repeat(32);

beforeEach(() => { resetMemoryStorage(); resetMemoryRepo(); });

const blank: Analysis = { v: 1, subject: 'other', hasHead: false, eyeLineY: 0, headLeftX: 0, headRightX: 0, tiltDeg: 0, traits: '', flagged: false, flagReason: '' };
/** A page whose avatar is `key` (only a live page's avatar is served). */
const pageWithAvatar = (key: string) => getRepo().createPage({
  slug: 'abc2345', ownerTokenHash: 'h', deviceId: 'd', name: 'N', avatarKey: key, analysis: blank, locale: 'en', ref: null,
  palette: { bg: '#000', bgDeep: '#000', bgLift: '#000', soft: '#000', ink: '#000', cream: '#fff', accent: '#f00', accentDeep: '#a00', hue: 0, hue2: 0, xmas: '#f00', xmasInk: '#fff' },
  anchor: { x: 0.5, y: 0.3, w: 0.4, tilt: 0, corner: false },
});

describe('GET /img/[...key]', () => {
  test('serves a hat with one-year immutable caching (content-hashed)', async () => {
    await getStorage().put(`h/${hex64}.webp`, new Uint8Array([1, 2, 3]), 'image/webp');
    const res = await call('h', `${hex64}.webp`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('cdn-cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  test('serves an avatar with short cache times: a deleted page\'s picture leaves the CDN within the hour', async () => {
    await getStorage().put(`a/${hex64}.webp`, new Uint8Array([1, 2, 3]), 'image/webp');
    await pageWithAvatar(`a/${hex64}.webp`);
    const res = await call('a', `${hex64}.webp`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
    expect(res.headers.get('cdn-cache-control')).toBe('public, max-age=3600');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  test('an avatar no live page has is 404, uncached: a deleted page\'s picture is refused even while its file exists', async () => {
    const key = `a/${hex64}.webp`;
    await getStorage().put(key, new Uint8Array([1, 2, 3]), 'image/webp');
    expect((await call('a', `${hex64}.webp`)).status).toBe(404);                // a file with no page
    const page = await pageWithAvatar(key);
    expect((await call('a', `${hex64}.webp`)).status).toBe(200);
    await getRepo().erasePage(page.id, blank);
    const res = await call('a', `${hex64}.webp`);
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await getStorage().get(key)).not.toBeNull();                         // refused, not missing
  });

  test('a failed page check answers 503, uncached', async () => {
    await getStorage().put(`a/${hex64}.webp`, new Uint8Array([1, 2, 3]), 'image/webp');
    const repo = getRepo();
    repo.isLiveAvatar = async () => { throw new Error('db down'); };
    const res = await call('a', `${hex64}.webp`);
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  test('a request with a query string is 404 (it would defeat the cache)', async () => {
    await getStorage().put(`h/${hex64}.webp`, new Uint8Array([1, 2, 3]), 'image/webp');
    for (const q of ['?v=1', '?', '?a=1&b=2']) {
      const res = await GET(new Request(`http://x/img/h/${hex64}.webp${q}`), { params: Promise.resolve({ key: ['h', `${hex64}.webp`] }) });
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  test.each([
    ['unknown key', ['a', `${'cd'.repeat(32)}.webp`]],
    ['path traversal', ['..', 'secret']],
    ['encoded slash', [`a%2F${hex64}.webp`]],
    ['private tmp key', ['tmp', 'abc.png']],
    ['bad extension', ['a', `${hex64}.png`]],
  ])('404s on %s', async (_n, key) => {
    await getStorage().put('tmp/abc.png', new Uint8Array([9]), 'image/png');
    const res = await call(...key);
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});
