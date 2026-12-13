import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { GET, POST } from '@/app/api/fusion/route';
import { FUSION_VERSION } from '@/shared/fusion';
import { mockAI } from './ai/mock';
import { setAIForTests } from './ai';
import { fuseWithOpenAI } from './ai/openai';
import { ProviderError } from './ai/types';
import { getDevice } from './device';
import { resetEnvForTests } from './env';
import { blendPortrait, FUSION_RESERVE_USD } from './fusion';
import { completed, fusionBalance, fusionPolicy, rewardFriend } from './fusionPolicy';
import { getRepo, resetMemoryRepo } from './repo';
import { resetMemoryStorage } from './storage';
import { makeHat } from './hats';
import { createGift } from './gifts';
import { createPage } from './pages';
import { DAY_MS } from './limits';

let png: Buffer;
const dummy = () => new AbortController().signal;
const blend = (deviceId = 'a') => blendPortrait({ deviceId, ipHash: 'ip', bytes: png }, dummy());
const signed = () => getDevice(new Request('https://x.test/'));
function request(cookie?: string, opts: { confirm?: boolean; scope?: string; origin?: string; slug?: string; token?: string; bytes?: Buffer } = {}) {
  const fd = new FormData();
  fd.set('frame', new File([new Uint8Array(opts.bytes ?? png)], 'avatar.png', { type: 'image/png' }));
  fd.set('scope', opts.scope ?? 'local');
  if (opts.slug) fd.set('slug', opts.slug);
  return new Request('https://x.test/api/fusion', { method: 'POST', body: fd,
    headers: { origin: opts.origin ?? 'https://x.test', ...(cookie ? { cookie } : {}),
      ...(opts.confirm === false ? {} : { 'x-confirm-fusion': FUSION_VERSION }),
      ...(opts.token ? { 'x-owner-token': opts.token } : {}) } });
}

beforeAll(async () => {
  png = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#a65b62' } }).png().toBuffer();
});
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('unexpected network request'); }));
  vi.stubEnv('REPO', 'memory');
  vi.stubEnv('AI_PROVIDER', 'mock');
  vi.stubEnv('MOCK_AI_DELAY_MS', '0');
  vi.stubEnv('MOCK_AI_FAIL', '0');
  vi.stubEnv('SANTA_ENABLE_FUSION', '1');
  vi.stubEnv('SANTA_FUSION_BASE', '1');
  vi.stubEnv('SANTA_FUSION_BONUS', '1');
  vi.stubEnv('SOFT_BUDGET_USD', '30');
  resetEnvForTests(); resetMemoryRepo(); resetMemoryStorage(); setAIForTests(mockAI());
});
afterEach(() => {
  vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); setAIForTests(null); resetEnvForTests();
});

describe('private portrait edit', () => {
  test('default-off switch and malformed allowances fail closed, including POST', async () => {
    const { setCookie: cookie } = signed();
    for (const [flag, base, bonus] of [['', '1', '1'], ['1', '', '1'], ['1', '-1', '1'], ['1', '1', 'oops'], ['1', '0', '0']]) {
      vi.stubEnv('SANTA_ENABLE_FUSION', flag); vi.stubEnv('SANTA_FUSION_BASE', base); vi.stubEnv('SANTA_FUSION_BONUS', bonus);
      expect(fusionPolicy().enabled).toBe(false);
      expect((await POST(request(cookie!))).status).toBe(404);
    }
    expect(await getRepo().sumCost(DAY_MS)).toBe(0);
  });

  test('a balance read, missing cookie, cross-site, no confirmation or forged page never starts an edit', async () => {
    const { setCookie: cookie } = signed();
    const res = await GET(new Request('https://x.test/api/fusion'));
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.json()).toMatchObject({ remaining: 1, earned: false });
    expect((await POST(request())).status).toBe(400);
    expect((await POST(request(cookie!, { confirm: false }))).status).toBe(403);
    expect((await POST(request(cookie!, { origin: 'https://other.test' }))).status).toBe(403);
    expect((await POST(request(cookie!, { scope: 'page', slug: 'who' }))).status).toBe(403);
    expect((await POST(request(cookie!, { slug: 'who' }))).status).toBe(400);
    expect((await POST(request(cookie!, { bytes: Buffer.from('not png') }))).status).toBe(422);
    expect(await getRepo().sumCost(DAY_MS)).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('a confirmed local edit is a private 1024 PNG, with only the browser credit deducted', async () => {
    const { id, setCookie: cookie } = signed();
    const res = await POST(request(cookie!));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-fusion-remaining')).toBe('0');
    expect(await sharp(Buffer.from(await res.arrayBuffer())).metadata()).toMatchObject({ width: 1024, height: 1024, format: 'png' });
    expect((await POST(request(cookie!))).status).toBe(429);
    expect((await fusionBalance(id)).status.remaining).toBe(0);
    expect((await fusionBalance('other')).status.remaining).toBe(1);
    expect(await getRepo().sumCost(DAY_MS)).toBeCloseTo(FUSION_RESERVE_USD);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('two simultaneous taps spend the same credit only once, an earned credit works immediately', async () => {
    const edit = vi.fn(async () => png);
    setAIForTests({ ...mockAI(), fuse: edit });
    const attempts = await Promise.allSettled([blend(), blend(), blend()]);
    expect(attempts.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(edit).toHaveBeenCalledTimes(1);
    await Promise.all([rewardFriend('a'), rewardFriend('a')]);
    expect((await fusionBalance('a')).status).toMatchObject({ remaining: 1, earned: true });
    expect((await blend()).remaining).toBe(0);
    await rewardFriend('a');
    await expect(blend()).rejects.toMatchObject({ code: 'tries_exhausted' });
    expect(edit).toHaveBeenCalledTimes(2);
  });

  test('blocked content and a depleted hat budget never call the image provider', async () => {
    const edit = vi.fn(async () => png);
    const ai = { ...mockAI(), fuse: edit };
    setAIForTests({ ...ai, moderator: { check: async () => ({ ok: false }) } });
    await expect(blend()).rejects.toMatchObject({ code: 'blocked' });
    setAIForTests(ai);
    await getRepo().addEvent({ kind: 'gen', costUsd: 30 });
    await expect(blend()).rejects.toMatchObject({ code: 'rate_limited' });
    expect(edit).not.toHaveBeenCalled();
    expect(await getRepo().countEvents(completed('a'))).toBe(0);
  });

  test('provider rejection, ambiguous outage, invalid image and rejected output never cost a user credit', async () => {
    const ai = mockAI();
    setAIForTests({ ...ai, fuse: async () => { throw new ProviderError('bad input', 400); } });
    await expect(blend('a')).rejects.toThrow();
    expect(await getRepo().sumCost(DAY_MS)).toBeCloseTo(0);
    setAIForTests({ ...ai, fuse: async () => { throw new Error('offline'); } });
    await expect(blend('b')).rejects.toThrow();
    setAIForTests({ ...ai, fuse: async () => Buffer.from('bad') });
    await expect(blend('c')).rejects.toMatchObject({ code: 'bad_image' });
    const check = vi.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false });
    setAIForTests({ ...ai, moderator: { check } });
    await expect(blend('d')).rejects.toMatchObject({ code: 'blocked' });
    expect(check).toHaveBeenCalledTimes(2);
    expect(await getRepo().sumCost(DAY_MS)).toBeCloseTo(3 * FUSION_RESERVE_USD);
    for (const id of ['a','b','c','d']) expect((await fusionBalance(id)).status.remaining).toBe(1);
  });

  test('only a real friend gift unlocks the one browser-wide bonus, not a share, admin, self or replay', async () => {
    const owner = 'recipient';
    const { page } = await createPage({ name: 'May', avatar: png, device: owner, locale: 'en' });
    const slug = page.slug;
    const give = async (device: string, admin = false) => {
      const o = { device, ipHash: 'ip', slug, admin };
      const { hat } = await makeHat({ ...o, source: { type: 'preset', id: 'classic' } });
      const body = { ...o, hatId: hat.id, giverName: '', message: '' };
      await createGift(body); await createGift(body);
    };
    await getRepo().addEvent({ kind: 'share', deviceId: owner });
    await give(owner, true); await give('operator', true);
    expect((await fusionBalance(owner)).status).toMatchObject({ earned: false, remaining: 1 });
    await give('friend-1'); await give('friend-2');
    expect((await fusionBalance(owner)).status).toMatchObject({ earned: true, remaining: 2 });
    expect(await getRepo().countEvents({ kind: 'fusion_friend', sinceMs: DAY_MS })).toBe(1);
    expect((await fusionBalance('friend-1')).status.remaining).toBe(1);
  });

  test('one provider request has a fixed editing prompt and one image only', async () => {
    const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      Response.json({ data: [{ b64_json: png.toString('base64') }] }));
    vi.stubGlobal('fetch', send);
    const out = await fuseWithOpenAI('test-only', png, dummy());
    expect(Buffer.from(out).equals(png)).toBe(true);
    expect(send).toHaveBeenCalledOnce();
    const [url, init] = send.mock.calls[0];
    const fd = init.body as FormData;
    expect(url).toBe('https://api.openai.com/v1/images/edits');
    expect(fd.getAll('image[]')).toHaveLength(1);
    expect(fd.has('image')).toBe(false);
    expect(fd.get('prompt')).toContain('exact location, scale and tilt');
    expect(fd.get('size')).toBe('1024x1024');
    expect(fd.get('quality')).toBe('low');
  });
});
