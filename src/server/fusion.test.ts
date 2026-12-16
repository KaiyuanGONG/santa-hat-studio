import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { GET, POST } from '@/app/api/fusion/route';
import { FUSION_MAX_BYTES, FUSION_VERSION } from '@/shared/fusion';
import { mockAI } from './ai/mock';
import { setAIForTests } from './ai';
import { fuseWithOpenAI } from './ai/openai';
import { fusionPrompt } from './ai/fusionPrompt';
import { FusionBlocked, ProviderError } from './ai/types';
import { getDevice } from './device';
import { resetEnvForTests } from './env';
import { blendPortrait, FUSION_REFS_RESERVE_USD, FUSION_RESERVE_USD } from './fusion';
import { completed, fusionBalance, fusionPolicy, rewardFriend } from './fusionPolicy';
import { getRepo, resetMemoryRepo } from './repo';
import { resetMemoryStorage } from './storage';
import { makeHat } from './hats';
import { createGift } from './gifts';
import { createPage } from './pages';
import { DAY_MS } from './limits';

let png: Buffer, cutout: Buffer;
const guide = { x: 0.5, y: 0.68, w: 0.4, tilt: -0.07 };
const pair = () => ({ hat: cutout, guide: JSON.stringify(guide) });
const dummy = () => new AbortController().signal;
const blend = (deviceId = 'a') => blendPortrait({ deviceId, ipHash: 'ip', bytes: png }, dummy());
const signed = () => getDevice(new Request('https://x.test/'));
type RequestOptions = {
  confirm?: boolean; scope?: string; origin?: string; slug?: string; token?: string; bytes?: Buffer;
  hat?: Buffer; guide?: string; amend?(fd: FormData): void;
};
function request(cookie?: string, opts: RequestOptions = {}) {
  const fd = new FormData();
  fd.set('frame', new File([new Uint8Array(opts.bytes ?? png)], 'avatar.png', { type: 'image/png' }));
  fd.set('scope', opts.scope ?? 'local');
  if (opts.hat) fd.set('hat', new File([new Uint8Array(opts.hat)], 'cutout.png', { type: 'image/png' }));
  if (opts.guide !== undefined) fd.set('guide', opts.guide);
  if (opts.slug) fd.set('slug', opts.slug);
  opts.amend?.(fd);
  return new Request('https://x.test/api/fusion', { method: 'POST', body: fd,
    headers: { origin: opts.origin ?? 'https://x.test', ...(cookie ? { cookie } : {}),
      ...(opts.confirm === false ? {} : { 'x-confirm-fusion': FUSION_VERSION }),
      ...(opts.token ? { 'x-owner-token': opts.token } : {}) } });
}

beforeAll(async () => {
  png = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#a65b62' } }).png().toBuffer();
  cutout = await sharp({ create: { width: 240, height: 128, channels: 4, background: '#147d50' } })
    .extend({ top: 192, bottom: 192, left: 136, right: 136, background: '#0000' }).png().toBuffer();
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
    expect(await getRepo().sumCost(DAY_MS)).toBeCloseTo(0.04, 6);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('one private edit with a separate cutout costs one credit, with no extra moderation requests', async () => {
    const { id, setCookie: cookie } = signed();
    const ai = mockAI(), edit = vi.fn(ai.fuse!), check = vi.fn(ai.moderator.check);
    setAIForTests({ ...ai, fuse: edit, moderator: { check } });
    const res = await POST(request(cookie!, pair()));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(check).not.toHaveBeenCalled();
    expect(edit).toHaveBeenCalledOnce();
    expect(edit.mock.calls[0][2]?.guide).toEqual(guide);
    const image = sharp(Buffer.from(await res.arrayBuffer()));
    expect(await image.metadata()).toMatchObject({ format: 'png', width: 1024, height: 1024 });
    const pixel = await image.extract({ left: 512, top: 534, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    expect(Array.from(pixel)).toEqual([20, 125, 80]);
    expect((await fusionBalance(id)).status.remaining).toBe(0);
    expect((await POST(request(cookie!))).status).toBe(429);
    expect(await getRepo().sumCost(DAY_MS)).toBeCloseTo(0.045, 6);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('the two-part reference must be complete, numeric, unambiguous and a visible transparent PNG', async () => {
    const { setCookie: cookie } = signed();
    const ai = mockAI(), edit = vi.fn(ai.fuse!), check = vi.fn(ai.moderator.check);
    setAIForTests({ ...ai, fuse: edit, moderator: { check } });
    const bad: RequestOptions[] = [
      { hat: cutout }, { guide: pair().guide }, { ...pair(), guide: '' },
      { ...pair(), guide: JSON.stringify({ ...guide, x: -0.1 }) },
      { ...pair(), guide: JSON.stringify({ ...guide, w: 10 }) },
      { ...pair(), guide: JSON.stringify({ ...guide, tilt: '0' }) },
      { ...pair(), guide: JSON.stringify({ ...guide, prompt: 'not allowed' }) },
      { ...pair(), amend: fd => fd.append('guide', pair().guide) },
      { ...pair(), amend: fd => fd.set('hat', 'not an upload') },
      { ...pair(), amend: fd => fd.set('hat', new Blob([new Uint8Array(cutout)], { type: 'image/jpeg' })) },
    ];
    for (const opts of bad) expect((await POST(request(cookie!, opts))).status).toBe(400);
    const solid = await sharp(png).resize(512).ensureAlpha().png().toBuffer();
    const blank = await sharp(solid).removeAlpha().ensureAlpha(0).png().toBuffer();
    for (const hat of [png, solid, blank, Buffer.from('not PNG')]) {
      expect((await POST(request(cookie!, { ...pair(), hat }))).status).toBe(422);
    }
    expect(check).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
    expect(await getRepo().sumCost(DAY_MS)).toBe(0);
  });

  test('both files share the upload limit, even if the body omits or understates its size', async () => {
    const { setCookie: cookie } = signed();
    const bytes = Buffer.alloc(FUSION_MAX_BYTES - 1024);
    for (const size of [1025, 8192]) {
      const req = request(cookie!, { ...pair(), bytes, hat: Buffer.alloc(size) });
      if (size > 4096) req.headers.set('content-length', '10');
      expect((await POST(req)).status).toBe(413);
    }
    expect(await getRepo().sumCost(DAY_MS)).toBe(0);
  });

  test('missing consent, missing page ownership or depleted budget cannot spend a credit', async () => {
    const { id, setCookie: cookie } = signed();
    const ai = mockAI(), edit = vi.fn(ai.fuse!);
    setAIForTests({ ...ai, fuse: edit });
    expect((await POST(request(cookie!, { ...pair(), confirm: false }))).status).toBe(403);
    expect((await POST(request(cookie!, { ...pair(), scope: 'page', slug: 'who' }))).status).toBe(403);
    expect(await getRepo().sumCost(DAY_MS)).toBe(0);
    // Enough budget for one legacy edit only.
    await getRepo().addEvent({ kind: 'gen', costUsd: 30 - (FUSION_RESERVE_USD + FUSION_REFS_RESERVE_USD) / 2 });
    expect((await POST(request(cookie!, pair()))).status).toBe(429);
    expect(edit).not.toHaveBeenCalled();
    expect((await fusionBalance(id)).status.remaining).toBe(1);
    expect((await POST(request(cookie!))).status).toBe(200);
  });

  test('a definite refusal refunds the full two-image reserve, while a blocked result keeps it without spending credit', async () => {
    const ai = mockAI();
    const twoImages = (deviceId: string) => blendPortrait({
      deviceId, ipHash: 'ip', bytes: png, reference: { hat: cutout, guide },
    }, dummy());
    setAIForTests({ ...ai, fuse: async () => { throw new ProviderError('bad input', 400); } });
    await expect(twoImages('refused')).rejects.toThrow();
    expect(await getRepo().sumCost(DAY_MS)).toBeCloseTo(0, 6);
    setAIForTests({ ...ai, fuse: async () => { throw new FusionBlocked(400, 'output'); } });
    await expect(twoImages('blocked')).rejects.toMatchObject({ code: 'blocked' });
    expect(await getRepo().sumCost(DAY_MS)).toBeCloseTo(FUSION_REFS_RESERVE_USD, 6);
    for (const id of ['refused', 'blocked']) expect((await fusionBalance(id)).status.remaining).toBe(1);
  });

  test.each([
    ['moderation_blocked', 'input', 0],
    ['moderation_blocked', 'output', FUSION_REFS_RESERVE_USD],
    ['moderation_blocked', 'unknown', FUSION_REFS_RESERVE_USD],
    ['content_policy_violation', 'unknown', FUSION_REFS_RESERVE_USD],
  ] as const)('private edit refuses %s at %s without logging personal data or spending a credit', async (code, stage, cost) => {
    const { id, setCookie: cookie } = signed();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const check = vi.fn(() => { throw new Error('unexpected extra moderation request'); });
    const details = code === 'moderation_blocked' ? {
      moderation_stage: stage === 'unknown' ? 'PRIVATE' : stage,
      categories: ['violence', 'PRIVATE', 'violence', { note: 'PRIVATE' }],
    } : undefined;
    const send = vi.fn().mockResolvedValueOnce(Response.json({ error: {
      code, message: 'PRIVATE', moderation_details: details,
    } }, { status: 400 }));
    vi.stubGlobal('fetch', send);
    setAIForTests({ ...mockAI(), moderator: { check }, fuse: (image, signal, hat) => fuseWithOpenAI('test-only', image, signal, hat) });
    const result = await POST(request(cookie!, pair()));
    expect(result.status).toBe(422);
    expect(await result.json()).toEqual({ error: 'blocked' });
    expect(result.headers.get('cache-control')).toBe('private, no-store');
    expect(warn.mock.calls).toEqual([['fusion blocked', { stage, categories: details ? ['violence'] : [] }]]);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0]).toBe('https://api.openai.com/v1/images/edits');
    expect(check).not.toHaveBeenCalled();
    expect((await fusionBalance(id)).status.remaining).toBe(1);
    expect(await getRepo().sumCost(DAY_MS)).toBeCloseTo(cost, 6);
  });

  test.each([
    [400, 'fusion_failed', 502], [422, 'fusion_failed', 502],
    [429, 'fusion_unavailable', 503], [503, 'fusion_unavailable', 503],
  ] as const)('ordinary HTTP %s errors are not mistaken for safety blocks', async (status, error, expected) => {
    const { id, setCookie: cookie } = signed();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const send = vi.fn().mockResolvedValueOnce(Response.json({ error: {
      code: 'invalid_request', message: 'PRIVATE moderation_blocked',
    } }, { status }));
    vi.stubGlobal('fetch', send);
    setAIForTests({ ...mockAI(), fuse: (image, signal, hat) => fuseWithOpenAI('test-only', image, signal, hat) });
    const result = await POST(request(cookie!));
    expect(result.status).toBe(expected);
    expect(await result.json()).toEqual({ error });
    expect(warn.mock.calls).toEqual([['fusion failed', { error: status }]]);
    expect(send).toHaveBeenCalledOnce();
    expect((await fusionBalance(id)).status.remaining).toBe(1);
  });

  test('a rejected edit releases its lock immediately but concurrent retries still make one edit', async () => {
    const edit = vi.fn().mockRejectedValueOnce(new FusionBlocked(400, 'input')).mockResolvedValue(png);
    setAIForTests({ ...mockAI(), fuse: edit });
    await expect(blend()).rejects.toMatchObject({ code: 'blocked' });
    expect(edit).toHaveBeenCalledOnce();
    const attempts = await Promise.allSettled([blend(), blend(), blend()]);
    expect(attempts.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(edit).toHaveBeenCalledTimes(2);
    expect(await getRepo().countEvents(completed('a'))).toBe(1);
    expect(await getRepo().sumCost(DAY_MS)).toBeCloseTo(FUSION_RESERVE_USD, 6);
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

  test('a depleted hat budget never calls the image provider', async () => {
    const edit = vi.fn(async () => png);
    const ai = { ...mockAI(), fuse: edit };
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
    await expect(blend('c')).rejects.toMatchObject({ code: 'fusion_failed' });
    setAIForTests({ ...ai, fuse: async () => { throw new FusionBlocked(400); } });
    await expect(blend('d')).rejects.toMatchObject({ code: 'blocked' });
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

  test.each([false, true])('one edit uses a fixed prompt and ordered PNGs, separate hat: %s', async separate => {
    const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      Response.json({ data: [{ b64_json: png.toString('base64') }] }));
    vi.stubGlobal('fetch', send);
    const reference = separate ? { hat: cutout, guide } : undefined;
    const out = await fuseWithOpenAI('test-only', png, dummy(), reference);
    expect(Buffer.from(out).equals(png)).toBe(true);
    expect(send).toHaveBeenCalledOnce();
    const [url, init] = send.mock.calls[0];
    const fd = init.body as FormData;
    expect(url).toBe('https://api.openai.com/v1/images/edits');
    const images = fd.getAll('image[]') as File[];
    expect(images.map(image => image.name)).toEqual(separate ? ['portrait.png', 'hat.png'] : ['portrait.png']);
    expect(Buffer.from(await images[0].arrayBuffer()).equals(png)).toBe(true);
    if (separate) expect(Buffer.from(await images[1].arrayBuffer()).equals(cutout)).toBe(true);
    expect(fd.has('image')).toBe(false);
    expect(fd.get('prompt')).toBe(fusionPrompt(reference?.guide));
    expect(fd.get('prompt')).not.toContain('exact location, scale and tilt');
    expect(fd.get('model')).toBe('gpt-image-2.6-flare');
    expect(fd.get('size')).toBe('1024x1024');
    expect(fd.get('quality')).toBe('low');
    expect(fd.has('moderation')).toBe(false); // provider default, never relaxed
  });
});
