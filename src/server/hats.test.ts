import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { COST_ANALYSIS, COST_AVATAR_HAT, COST_HAT_COPY, COST_WORD_HAT, HAT_ROUTE_MS, IP_TRIES_PER_HOUR, JOB_STALE_MS, PAGE_MAX_GIFTS, TRIES_PER_PAGE } from '@/shared/limits';
import { setAIForTests } from './ai';
import { mockAI } from './ai/mock';
import { ProviderError, type HatMaker } from './ai/types';
import { makeHat, type HatSource } from './hats';
import { rollRarity } from './rarity';
import { readJob, runHatJob } from './jobs';
import { createGift } from './gifts';
import { createPage, getPublicPage } from './pages';
import { getRepo, resetMemoryRepo } from './repo';
import { getStorage, resetMemoryStorage } from './storage';

// getStorage() builds a fresh wrapper per call, so a spy on one instance would never be hit: fail via switches.
const storageFault = vi.hoisted(() => ({ failNextPut: false, failNextDelete: false }));
vi.mock('./storage', async (orig) => {
  const real = await orig<typeof import('./storage')>();
  return {
    ...real,
    getStorage: () => {
      const s = real.getStorage();
      return {
        get: (k: string) => s.get(k),
        put: (k: string, b: Uint8Array, t: string) => {
          if (storageFault.failNextPut) { storageFault.failNextPut = false; return Promise.reject(new Error('disk full')); }
          return s.put(k, b, t);
        },
        delete: (k: string) => {
          if (storageFault.failNextDelete) { storageFault.failNextDelete = false; return Promise.reject(new Error('storage down')); }
          return s.delete(k);
        },
      };
    },
  };
});

let tealJpeg: Buffer;
let redJpeg: Buffer;
let slug: string;
let warn: ReturnType<typeof vi.spyOn>;
let pending: (() => Promise<void>) | undefined;
const schedule = (f: () => Promise<void>) => { pending = f; };

beforeAll(async () => {
  tealJpeg = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
  redJpeg = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#c83c3c' } }).jpeg().toBuffer();
});
beforeEach(async () => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
  pending = undefined;
  storageFault.failNextPut = false; storageFault.failNextDelete = false;
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});   // the deliberate operator warnings
  slug = (await createPage({ name: 'Mia', avatar: tealJpeg, device: 'owner', locale: 'en' })).page.slug;
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const args = (source: HatSource, o: Partial<{ device: string; slug: string; ipHash: string }> = {}) =>
  ({ slug, source, device: 'd1', ipHash: 'i', ...o });
const word = (w: string) => ({ type: 'word', word: w }) as const;
const avatar = (bytes: Uint8Array = tealJpeg) => ({ type: 'avatar', bytes }) as const;
const sampleCard = {
  'zh-CN': ['迟到', '早知道雪会停，就不拿盆了。', '雪 80% · 盆 15% · 水 5%'],
  en: ['Too late', 'I brought a bucket. It stopped snowing.', 'snow 80% · pail 15% · water 5%'],
} as const;
const genCount = () => getRepo().countEvents({ kind: 'gen', sinceMs: 60_000 });
const refundCount = () => getRepo().countEvents({ kind: 'gen_refund', sinceMs: 60_000 });
const analysisCount = () => getRepo().countEvents({ kind: 'analysis', deviceId: 'd1', sinceMs: 60_000 });
const spend = () => getRepo().sumCost(60_000);
/** A generation recorded earlier (what an admitted job writes). */
const reserved = (o: { device: string; ipHash: string; costUsd: number }) =>
  getRepo().addEvent({ kind: 'gen', deviceId: o.device, ipHash: o.ipHash, pageId: 'x', costUsd: o.costUsd });

function withMaker(make: () => Promise<Uint8Array>) {
  const maker: HatMaker = { name: 'stub', fromAvatar: make, fromWord: make };
  setAIForTests({ ...mockAI(), makers: [maker] });
}

describe('makeHat', () => {
  test('a full page rejects even a preset or operator before any attempt, upload or analysis', async () => {
    const repo = getRepo();
    vi.spyOn(repo, 'countVisibleGifts').mockResolvedValue(PAGE_MAX_GIFTS);
    const admit = vi.spyOn(repo, 'admit');
    const ai = mockAI();
    const check = vi.spyOn(ai.moderator, 'check');
    setAIForTests(ai);
    for (const source of [word('snow'), avatar(new Uint8Array([0])), { type: 'preset', id: 'classic' } as const]) {
      await expect(makeHat(args(source), { schedule })).rejects.toMatchObject({ code: 'page_full', status: 409 });
    }
    await expect(makeHat({ ...args(word('snow')), admin: true }, { schedule })).rejects.toMatchObject({ code: 'page_full' });
    expect(admit).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });

  test('no spend if scheduling fails after creating the job', async () => {
    const r = await makeHat(args(avatar()), { schedule() { throw new Error('schedule unavailable'); } });
    expect(r).toMatchObject({ jobId: null, hat: { status: 'failed', rarity: 'N' } });
    expect(await refundCount()).toBe(1);
    expect(await spend()).toBeCloseTo(COST_ANALYSIS);
    expect(await getStorage().get(`tmp/${r.hat.id}.png`)).toBeNull();
  });
  test('word hat: instant kit spec, then the job makes it an AI hat', async () => {
    const r = await makeHat(args(word(' 暴富 ')), { schedule });
    expect(r.hat).toMatchObject({ status: 'pending', image: null, spec: { id: 'gold' }, source: 'word', word: '暴富' });
    expect(r.triesLeft).toBe(TRIES_PER_PAGE - 1);
    expect(r.jobId).not.toBeNull();
    // the spend is reserved when the job is admitted, before it runs
    expect(await genCount()).toBe(1);
    expect(await spend()).toBeCloseTo(COST_WORD_HAT);
    await pending!();
    const j = await readJob(r.jobId!, 'd1');
    expect(j.status).toBe('done');
    expect(j.hat.status).toBe('ready');
    expect(j.hat.image).toMatchObject({ bw: 300 });
    expect(j.hat.image!.url).toMatch(/^\/img\/h\//);
    expect(await genCount()).toBe(1);   // success records nothing more
    expect(await spend()).toBeCloseTo(COST_WORD_HAT);
  });

  test('avatar hat: spec comes from the giver avatar traits and palette', async () => {
    const r = await makeHat(args(avatar()), { schedule: () => {} });
    expect(r.hat.spec).toMatchObject({ topper: 'cat', from: '你的头像' });
    expect(r.hat.source).toBe('avatar');
  });

  test('avatar hat: the analysis is paid for and the generation reserved', async () => {
    await makeHat(args(avatar()), { schedule: () => {} });
    expect(await analysisCount()).toBe(1);
    expect(await genCount()).toBe(1);
    expect(await spend()).toBeCloseTo(COST_ANALYSIS * 2 + COST_AVATAR_HAT);   // the owner's page analysis + this one
  });

  test('avatar hat with the budget spent: no analysis call, kit hat (tier N), no error', async () => {
    const analyze = vi.fn(async () => { throw new Error('must not be called'); });
    setAIForTests({ ...mockAI(), analyzer: { analyze } });
    await reserved({ device: 'x', ipHash: 'x', costUsd: 30 });
    const r = await makeHat(args(avatar()), { schedule: () => { throw new Error('must not schedule'); } });
    expect(analyze).not.toHaveBeenCalled();
    expect(r).toMatchObject({ jobId: null, hat: { status: 'failed', source: 'avatar', rarity: 'N' } });
    expect(await analysisCount()).toBe(0);
    expect(warn).toHaveBeenCalledWith('analysis skipped', { reason: 'budget' });
  });

  test('the avatar copy for the image model is deleted when the job ends, on success and on failure', async () => {
    const a = await makeHat(args(avatar()), { schedule });
    expect(await getStorage().get(`tmp/${a.hat.id}.png`)).not.toBeNull();
    await pending!();
    expect(await getStorage().get(`tmp/${a.hat.id}.png`)).toBeNull();
    withMaker(() => Promise.reject(new Error('boom')));
    const b = await makeHat(args(avatar(redJpeg)), { schedule });
    await pending!();
    expect((await readJob(b.jobId!, 'd1')).status).toBe('failed');
    expect(await getStorage().get(`tmp/${b.hat.id}.png`)).toBeNull();
  });

  test('a failed delete of the avatar copy is logged, the hat is still made', async () => {
    const a = await makeHat(args(avatar()), { schedule });
    storageFault.failNextDelete = true;
    await pending!();
    expect((await readJob(a.jobId!, 'd1')).status).toBe('done');
    expect(warn).toHaveBeenCalledWith('tmp delete failed', { hat: a.hat.id, error: 'Error' });
  });

  test('per-IP tries are checked before the picture is decoded or sent anywhere', async () => {
    const repo = getRepo();
    for (let i = 0; i < IP_TRIES_PER_HOUR; i++) await repo.addEvent({ kind: 'try', deviceId: 'x' + i, ipHash: 'busy', pageId: 'p' });
    const analyze = vi.fn();
    setAIForTests({ ...mockAI(), analyzer: { analyze } });
    await expect(makeHat({ ...args({ type: 'avatar', bytes: new Uint8Array([1, 2, 3]) }), ipHash: 'busy' })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(analyze).not.toHaveBeenCalled();
  });

  test('a device that gave its picture hat on one page gets a copy of it on another page (no job)', async () => {
    const a = await makeHat(args(avatar()), { schedule });
    await pending!();
    await createGift({ slug, hatId: a.hat.id, giverName: 'Bo', message: '', device: 'd1', ipHash: 'i' });
    const other = (await createPage({ name: 'Leo', avatar: tealJpeg, device: 'owner2', locale: 'en' })).page.slug;
    const c = await makeHat(args(avatar(), { slug: other }), { schedule: () => { throw new Error('must not schedule'); } });
    expect(c.jobId).toBeNull();
    expect(c.hat.id).not.toBe(a.hat.id);
    expect(c.hat).toMatchObject({ status: 'ready', source: 'avatar', rarity: (await readJob(a.jobId!, 'd1')).hat.rarity });
    expect(c.triesLeft).toBe(TRIES_PER_PAGE - 1);
  });

  test('preset: no job, no model call, tier N, no try spent', async () => {
    const r = await makeHat(args({ type: 'preset', id: 'classic' }, { device: 'd' }));
    expect(r.jobId).toBeNull();
    expect(r.hat).toMatchObject({ status: 'ready', image: null, spec: { id: 'classic' }, source: 'preset', rarity: 'N' });
    expect(r.triesLeft).toBe(TRIES_PER_PAGE);
    // the request is still counted against the network (a device-less try event)
    const page = (await getRepo().getPageBySlug(slug))!;
    expect(await getRepo().countEvents({ kind: 'try', ipHash: 'i', pageId: page.id, sinceMs: 60_000 })).toBe(1);
    expect(await getRepo().countEvents({ kind: 'try', deviceId: 'd', sinceMs: 60_000 })).toBe(0);
  });

  test('presets are refused at the per-network cap', async () => {
    for (let i = 0; i < IP_TRIES_PER_HOUR; i++) await getRepo().addEvent({ kind: 'try', ipHash: 'busy', pageId: 'p' });
    await expect(makeHat(args({ type: 'preset', id: 'classic' }, { ipHash: 'busy' }))).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
  });

  test('blocked word, unknown page, a try past TRIES_PER_PAGE', async () => {
    await expect(makeHat(args(word('BLOCKME')))).rejects.toMatchObject({ code: 'blocked', status: 422 });
    await expect(makeHat(args(word('a'), { slug: 'nope234' }))).rejects.toMatchObject({ code: 'not_found' });
    for (let i = 0; i < TRIES_PER_PAGE - 1; i++) await makeHat(args(word('a'), { device: 'six' }), { schedule: () => {} });
    await makeHat(args(word('a'), { device: 'six' }), { schedule: () => {} });
    await expect(makeHat(args(word('a'), { device: 'six' }))).rejects.toMatchObject({ code: 'tries_exhausted' });
  });

  test('validation failures and unknown pages do not consume a try; a blocked word does', async () => {
    await expect(makeHat(args(word('   ')))).rejects.toMatchObject({ code: 'bad_input', status: 400 });
    await expect(makeHat(args(word('123456789')))).rejects.toMatchObject({ code: 'bad_input' });
    await expect(makeHat(args({ type: 'preset', id: 'nope' }))).rejects.toMatchObject({ code: 'bad_input' });
    await expect(makeHat(args({ type: 'preset', id: 'toString' }))).rejects.toMatchObject({ code: 'bad_input' });
    await expect(makeHat(args({ type: 'avatar', bytes: new Uint8Array(0) }))).rejects.toMatchObject({ code: 'bad_image' });
    await expect(makeHat(args(word('a'), { slug: 'nope234' }))).rejects.toMatchObject({ code: 'not_found' });
    expect((await makeHat(args(word('a')), { schedule: () => {} })).triesLeft).toBe(TRIES_PER_PAGE - 1);
    await expect(makeHat(args(word('BLOCKME')))).rejects.toMatchObject({ code: 'blocked' });
    expect((await makeHat(args(word('b')), { schedule: () => {} })).triesLeft).toBe(TRIES_PER_PAGE - 3);
  });

  test('an undecodable picture costs a try (the try is taken before any image work)', async () => {
    await expect(makeHat(args({ type: 'avatar', bytes: new Uint8Array(5) }))).rejects.toMatchObject({ code: 'bad_image' });
    expect((await makeHat(args(word('a')), { schedule: () => {} })).triesLeft).toBe(TRIES_PER_PAGE - 2);
  });

  test('a flagged avatar is blocked', async () => {
    const m = mockAI();
    setAIForTests({ ...m, analyzer: { analyze: async () => ({ ...(await m.analyzer.analyze(new Uint8Array())), flagged: true }) } });
    await expect(makeHat(args(avatar()))).rejects.toMatchObject({ code: 'blocked', status: 422 });
  });

  test('a moderation outage propagates (fails closed)', async () => {
    const { AppError } = await import('./errors');
    setAIForTests({ ...mockAI(), moderator: { check: async () => { throw new AppError('moderation_unavailable', 503); } } });
    await expect(makeHat(args(word('hi')))).rejects.toMatchObject({ code: 'moderation_unavailable', status: 503 });
  });

  test('a device at its generation cap still gets a kit hat and presets, no error', async () => {
    for (let i = 0; i < 20; i++) await reserved({ device: 'd1', ipHash: 'x' + i, costUsd: 0 });
    const r = await makeHat(args(word('暴富')), { schedule: () => { throw new Error('no'); } });
    expect(r).toMatchObject({ jobId: null, hat: { status: 'failed', spec: { id: 'gold' }, rarity: 'N' } });
    const p = await makeHat(args({ type: 'preset', id: 'classic' }));
    expect(p.hat.status).toBe('ready');
  });

  test('budget spent: no job, kit hat only, gift still possible', async () => {
    await reserved({ device: 'x', ipHash: 'x', costUsd: 30 });
    const r = await makeHat(args(word('暴富')), { schedule: () => { throw new Error('no'); } });
    expect(r.jobId).toBeNull();
    expect(r.hat.status).toBe('failed');
    expect(r.hat.spec.id).toBe('gold');
    expect(await genCount()).toBe(1);   // nothing reserved for a hat that is not made
  });

  test('parallel requests see each other\'s reservations (in-flight work counts)', async () => {
    // room for exactly one word hat (the owner's page analysis is already in the day's spend)
    await reserved({ device: 'x', ipHash: 'x', costUsd: 30 - COST_WORD_HAT - (await spend()) });
    const first = await makeHat(args(word('暴富'), { device: 'a' }), { schedule: () => {} });
    const second = await makeHat(args(word('上岸'), { device: 'b' }), { schedule: () => { throw new Error('no'); } });
    expect(first.jobId).not.toBeNull();
    expect(second.jobId).toBeNull();
  });

  test('20 parallel requests from one device on one page: exactly TRIES_PER_PAGE hats, the rest tries_exhausted', async () => {
    const got = await Promise.allSettled(Array.from({ length: 20 }, (_, n) => makeHat(args(word('w' + n)), { schedule: () => {} })));
    expect(got.filter((r) => r.status === 'fulfilled')).toHaveLength(TRIES_PER_PAGE);
    expect(got.every((r) => r.status === 'fulfilled' || (r.reason as { code: string }).code === 'tries_exhausted')).toBe(true);
  });

  test('storing the model input failing after admission: kit hat (failed), no job, no error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    storageFault.failNextPut = true;
    const r = await makeHat(args(avatar()), { schedule: () => { throw new Error('must not schedule'); } });
    expect(r).toMatchObject({ jobId: null, hat: { status: 'failed', source: 'avatar' } });
    expect((await getRepo().getHat(r.hat.id))!.status).toBe('failed');
    expect(await getStorage().get(`tmp/${r.hat.id}.png`)).toBeNull();
    expect(warn).toHaveBeenCalledWith('hat job not started', { hat: r.hat.id, error: 'Error' });
    expect(log).not.toHaveBeenCalled();
  });

  test('creating the job failing after admission: the model input is deleted, kit hat (failed), no error', async () => {
    vi.spyOn(getRepo(), 'createJob').mockRejectedValue(new Error('db down'));
    const r = await makeHat(args(avatar()), { schedule: () => { throw new Error('must not schedule'); } });
    expect(r).toMatchObject({ jobId: null, hat: { status: 'failed' } });
    expect((await getRepo().getHat(r.hat.id))!.status).toBe('failed');
    expect(await getStorage().get(`tmp/${r.hat.id}.png`)).toBeNull();
    expect(warn).toHaveBeenCalledWith('hat job not started', { hat: r.hat.id, error: 'Error' });
  });
});

describe('runHatJob and readJob', () => {
  test('the original route deadline covers time spent queued, without a late paid call', async () => {
    const make = vi.fn(mockAI().makers[0]!.fromWord);
    setAIForTests({ ...mockAI(), makers: [{ ...mockAI().makers[0]!, fromWord: make }] });
    const r = await makeHat(args(word('snow')), { schedule });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + HAT_ROUTE_MS - 1_000);
    await pending!();
    vi.useRealTimers();
    expect(make).not.toHaveBeenCalled();
    expect(await refundCount()).toBe(1);
    expect(await readJob(r.jobId!, 'd1')).toMatchObject({ status: 'failed', hat: { rarity: 'N' } });
  });

  test('concurrent requests and duplicate callbacks share one render, retaining per-device jobs', async () => {
    const make = vi.fn(() => mockAI().makers[0]!.fromWord('snow', new AbortController().signal));
    const before = await spend();
    const writeCard = vi.fn(async () => sampleCard);
    setAIForTests({ ...mockAI(), writeCard, makers: [{ ...mockAI().makers[0]!, fromWord: make }] });
    const tasks: (() => Promise<void>)[] = [];
    const r = await Promise.all(['d1', 'd2', 'd3'].map(device =>
      makeHat(args(word('snow'), { device }), { schedule: run => tasks.push(run) })));
    await Promise.all([tasks[0]!(), tasks[0]!(), tasks[1]!()]);
    await tasks[2]!();  // queued before the render, started after it
    const jobs = await Promise.all(r.map((made, i) => readJob(made.jobId!, 'd' + (i + 1))));
    expect(jobs.map(j => j.status)).toEqual(['done', 'done', 'done']);
    expect(new Set(jobs.map(j => j.hat.id)).size).toBe(3);
    expect(new Set(jobs.map(j => j.hat.image?.url)).size).toBe(1);
    expect(make).toHaveBeenCalledOnce();
    const hit = await makeHat(args(word('snow'), { device: 'd4' }), { schedule });
    expect(hit.jobId).toBeNull();
    for (const h of [...jobs.map(j => j.hat), hit.hat]) expect(h.spec.card).toEqual(sampleCard);
    expect(writeCard).toHaveBeenCalledOnce();
    expect(writeCard).toHaveBeenCalledWith({ word: 'snow' }, expect.any(AbortSignal));
    expect(await refundCount()).toBe(2);
    expect(await spend() - before).toBeCloseTo(COST_WORD_HAT + COST_HAT_COPY, 6);
  });

  test.each([false, true])('shared and queued photos use the rendered design, keeping each owner and tier (card: %s)', async withCard => {
    const ai = mockAI(), analysis = await ai.analyzer.analyze(tealJpeg);
    // The same photo can be described differently before a render wins the race.
    vi.spyOn(ai.analyzer, 'analyze').mockResolvedValueOnce({ ...analysis, traits: 'dog' })
      .mockResolvedValue({ ...analysis, traits: 'cat' });
    const make = vi.fn(ai.makers[0]!.fromAvatar);
    setAIForTests({ ...ai, ...(withCard && { writeCard: async () => sampleCard }), makers: [{ ...ai.makers[0]!, fromAvatar: make }] });
    const tasks: (() => Promise<void>)[] = [];
    const queue = (device: string) => makeHat(args(avatar(), { device }), { schedule: run => tasks.push(run) });
    const a = await queue('a'), b = await queue('b'), c = await queue('c');
    expect([a, b, c].map(r => r.hat.spec.shape)).toEqual(['earflap', 'beanie', 'beanie']);
    const repo = getRepo();
    await repo.updateHat(b.hat.id, { rarity: a.hat.rarity === 'SSR' ? 'R' : 'SSR' });
    const before = await Promise.all([b, c].map(r => repo.getHat(r.hat.id)));

    await Promise.all([tasks[0]!(), tasks[1]!()]);
    await tasks[2]!();

    expect(make).toHaveBeenCalledOnce();
    const rendered = (await repo.getHat(a.hat.id))!;
    expect(rendered.spec).toEqual({ ...a.hat.spec, ...(withCard && { card: sampleCard }) });
    for (const previous of before) {
      expect(await repo.getHat(previous!.id)).toEqual({
        ...previous, status: 'ready', kind: 'ai', spec: rendered.spec, image: rendered.image, imageKey: rendered.imageKey,
      });
    }
    await expect(readJob(b.jobId!, 'a')).rejects.toMatchObject({ code: 'not_found' });
  });

  test('a photo sends only public hat features to the writer, then moderates the bilingual output', async () => {
    const writeCard = vi.fn(async () => sampleCard);
    const ai = mockAI();
    const check = vi.spyOn(ai.moderator, 'check');
    setAIForTests({ ...ai, writeCard });
    const r = await makeHat(args(avatar()), { schedule });
    await pending!();
    const { pattern, topper, body, brim } = r.hat.spec;
    expect(writeCard).toHaveBeenCalledWith({ pattern, topper, body, brim }, expect.any(AbortSignal));
    expect(check).toHaveBeenLastCalledWith({ text: [...sampleCard['zh-CN'], ...sampleCard.en].join('\n') }, expect.any(AbortSignal));
    expect((await readJob(r.jobId!, 'd1')).hat.spec.card).toEqual(sampleCard);
  });

  test.each(['failure', 'blocked', 'budget'])('%s skips optional copy without losing the image or tier', async why => {
    const writeCard = vi.fn(async () => {
      if (why === 'failure') throw new Error('private response');
      return sampleCard;
    });
    const ai = mockAI();
    if (why === 'blocked') vi.spyOn(ai.moderator, 'check').mockImplementation(async ({ text }) => ({ ok: !text?.includes('bucket') }));
    setAIForTests({ ...ai, writeCard });
    const r = await makeHat({ ...args(word('snow')), admin: true, rarity: 'SSR' }, { schedule });
    if (why === 'budget') await reserved({ device: 'x', ipHash: 'x', costUsd: 30 - await spend() });
    await pending!();
    const { hat } = await readJob(r.jobId!, 'd1');
    expect(hat).toMatchObject({ status: 'ready', rarity: 'SSR' });
    expect(hat.image).not.toBeNull();
    expect(hat.spec.card).toBeUndefined();
    expect(writeCard).toHaveBeenCalledTimes(why === 'budget' ? 0 : 1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('private response');
  });

  test('unknown error messages and custom error names stay out of job records and logs', async () => {
    withMaker(async () => { throw Object.assign(new Error('private data'), { name: 'private name' }); });
    const r = await makeHat(args(word('snow')), { schedule });
    await pending!();
    expect((await getRepo().getJob(r.jobId!))!.error).toBe('Error');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('private');
  });

  test('an ambiguous successful hat update never demotes the image', async () => {
    const r = await makeHat(args(word('snow')), { schedule });
    const repo = getRepo();
    const update = repo.updateHat.bind(repo);
    vi.spyOn(repo, 'updateHat').mockImplementationOnce(async (id, patch) => {
      await update(id, patch);
      throw new Error('reply lost');
    });
    await pending!();
    expect(await readJob(r.jobId!, 'd1')).toMatchObject({ status: 'done', hat: { status: 'ready' } });
    expect(await refundCount()).toBe(0);
  });
  const opaque = () => sharp({ create: { width: 256, height: 256, channels: 4, background: '#d8404f' } }).png().toBuffer().then((b) => new Uint8Array(b));
  test.each([
    ['model throws', () => Promise.reject(new Error('boom'))],
    ['model returns a fully opaque image', opaque],
    ['model returns garbage bytes', () => Promise.resolve(new Uint8Array([1, 2, 3, 4]))],
  ])('%s: job failed, hat failed, nothing thrown', async (_n, make) => {
    withMaker(make);
    const r = await makeHat(args(word('hi')), { schedule });
    await expect(pending!()).resolves.toBeUndefined();
    const j = await readJob(r.jobId!, 'd1');
    expect(j.status).toBe('failed');
    expect(j.hat).toMatchObject({ status: 'failed', image: null, rarity: 'N' });
    expect(await genCount()).toBe(1);   // the reservation is kept: assume the work was billed
    expect(await refundCount()).toBe(0);
    expect(await spend()).toBeCloseTo(COST_WORD_HAT);
    expect(warn).toHaveBeenCalledWith('hat job failed', expect.objectContaining({ job: r.jobId, hat: r.hat.id, provider: 'stub' }));
  });

  test('a definite refusal (HTTP 400) gives the reservation back', async () => {
    withMaker(() => Promise.reject(new ProviderError('image generation failed: 400 {}', 400)));
    const r = await makeHat(args(word('hi')), { schedule });
    await pending!();
    expect((await readJob(r.jobId!, 'd1')).status).toBe('failed');
    expect(await genCount()).toBe(1);
    expect(await refundCount()).toBe(1);
    expect(await spend()).toBeCloseTo(0);
    expect(warn).toHaveBeenCalledWith('hat job failed', { job: r.jobId, hat: r.hat.id, provider: 'stub', error: 400 });
  });

  test.each([
    ['a timeout', () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')), 'TimeoutError'],
    ['an HTTP 500', () => Promise.reject(new ProviderError('500', 500)), 500],
    ['an HTTP 408', () => Promise.reject(new ProviderError('408', 408)), 408],
    ['an HTTP 429', () => Promise.reject(new ProviderError('429', 429)), 429],
    ['an opaque image', () => sharp({ create: { width: 64, height: 64, channels: 4, background: '#d8404f' } }).png().toBuffer().then((b) => new Uint8Array(b)), 'AppError'],
  ] as const)('no refund after %s', async (_n, make, error) => {
    withMaker(make);
    const r = await makeHat(args(word('hi')), { schedule });
    await pending!();
    expect(await refundCount()).toBe(0);
    expect(await spend()).toBeCloseTo(COST_WORD_HAT);
    expect(warn).toHaveBeenCalledWith('hat job failed', { job: r.jobId, hat: r.hat.id, provider: 'stub', error });
  });

  test('a refund only when every maker refused', async () => {
    const refuse: HatMaker = { name: 'a', fromAvatar: () => Promise.reject(new ProviderError('400', 400)), fromWord: () => Promise.reject(new ProviderError('400', 400)) };
    const down: HatMaker = { name: 'b', fromAvatar: () => Promise.reject(new ProviderError('503', 503)), fromWord: () => Promise.reject(new ProviderError('503', 503)) };
    setAIForTests({ ...mockAI(), makers: [refuse, down] });
    await makeHat(args(word('hi')), { schedule });
    await pending!();
    expect(await refundCount()).toBe(0);
  });

  test('falls through to the next maker when the first fails', async () => {
    const ok = mockAI().makers[0]!;
    const bad: HatMaker = { name: 'bad', fromAvatar: () => Promise.reject(new Error('x')), fromWord: () => Promise.reject(new Error('x')) };
    setAIForTests({ ...mockAI(), makers: [bad, ok] });
    const r = await makeHat(args(avatar()), { schedule });
    await pending!();
    expect((await readJob(r.jobId!, 'd1')).status).toBe('done');
    expect((await getRepo().getJob(r.jobId!))!.provider).toBe('mock');
  });

  test('a job that is not queued is left alone', async () => {
    const r = await makeHat(args(word('hi')), { schedule });
    await pending!();
    const before = await genCount();
    await runHatJob(r.jobId!);
    expect(await genCount()).toBe(before);
  });

  test('a job stuck in running is failed on read after JOB_STALE_MS', async () => {
    const r = await makeHat(args(word('hi')), { schedule: () => {} });
    await getRepo().updateJob(r.jobId!, { status: 'running' });
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + JOB_STALE_MS + 1);
    const j = await readJob(r.jobId!, 'd1');
    vi.useRealTimers();
    expect(j).toMatchObject({ status: 'failed', hat: { status: 'failed' } });
    expect((await readJob(r.jobId!, 'd1')).hat.status).toBe('failed');
  });

  test('a stale avatar job: the hat ends as the tier-N kit hat and the friend\'s picture for the model is deleted', async () => {
    const r = await makeHat(args(avatar()), { schedule: () => {} });           // the job never runs (killed)
    expect(await getStorage().get(`tmp/${r.hat.id}.png`)).not.toBeNull();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + JOB_STALE_MS + 1);
    const j = await readJob(r.jobId!, 'd1');
    vi.useRealTimers();
    expect(j).toMatchObject({ status: 'failed', hat: { status: 'failed', rarity: 'N', source: 'avatar' } });
    expect((await getRepo().getHat(r.hat.id))!).toMatchObject({ status: 'failed', rarity: 'N', kind: 'kit' });
    expect(await getStorage().get(`tmp/${r.hat.id}.png`)).toBeNull();
  });

  test('a queued job is not stale before JOB_STALE_MS', async () => {
    const r = await makeHat(args(word('hi')), { schedule: () => {} });
    expect((await readJob(r.jobId!, 'd1')).status).toBe('queued');
  });

  test('reading a finished job twice gives the same answer; another device or a bad id gets not_found', async () => {
    const r = await makeHat(args(word('hi')), { schedule });
    await pending!();
    const a = await readJob(r.jobId!, 'd1');
    expect(await readJob(r.jobId!, 'd1')).toEqual(a);
    await expect(readJob(r.jobId!, 'other')).rejects.toMatchObject({ code: 'not_found', status: 404 });
    await expect(readJob('not-a-uuid', 'd1')).rejects.toMatchObject({ code: 'not_found' });
    await expect(readJob('00000000-0000-4000-8000-000000000000', 'd1')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('runHatJob bookkeeping failures keep the finished hat', () => {
  function twoMakers() {
    const first = mockAI().makers[0]!;
    const second = vi.fn(() => Promise.reject(new Error('second maker must not run')));
    const spare: HatMaker = { name: 'spare', fromAvatar: second, fromWord: second };
    setAIForTests({ ...mockAI(), makers: [first, spare] });
    return second;
  }

  test('the admission failing: no job (no spend without a record), the kit hat still comes back, logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const repo = getRepo();
    const real = repo.admit.bind(repo);
    vi.spyOn(repo, 'admit').mockImplementation(async (o) => { if (o.event.kind === 'gen') throw new Error('db down'); return real(o); });
    const r = await makeHat(args(word('暴富')), { schedule: () => { throw new Error('must not schedule'); } });
    expect(r).toMatchObject({ jobId: null, hat: { status: 'failed', spec: { id: 'gold' } } });
    expect((await repo.getHat(r.hat.id))!.status).toBe('failed');
    expect(log).toHaveBeenCalled();
  });

  test('success records no further spend: the job only reads its reservation', async () => {
    const second = twoMakers();
    const r = await makeHat(args(word('hi')), { schedule });
    const add = vi.spyOn(getRepo(), 'addEvent');
    await pending!();
    const j = await readJob(r.jobId!, 'd1');
    expect(j.status).toBe('done');
    expect(j.hat).toMatchObject({ status: 'ready' });
    expect(second).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });

  test('updateJob(done) failing: hat stays ready, second maker not called', async () => {
    const second = twoMakers();
    const r = await makeHat(args(word('hi')), { schedule });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const repo = getRepo();
    const real = repo.updateJob.bind(repo);
    vi.spyOn(repo, 'updateJob').mockImplementation(async (id, patch) => {
      if (patch.status === 'done') throw new Error('db down');
      return real(id, patch);
    });
    await pending!();
    const hat = (await repo.getHat((await repo.getJob(r.jobId!))!.hatId))!;
    expect(hat).toMatchObject({ status: 'ready', kind: 'ai' });
    expect(hat.image).not.toBeNull();
    expect(second).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalled();
  });

  test('storage.put failing: hat and job failed, second maker not called, spend kept', async () => {
    const second = twoMakers();
    const r = await makeHat(args(word('hi')), { schedule });
    storageFault.failNextPut = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await pending!();
    const j = await readJob(r.jobId!, 'd1');
    expect(j).toMatchObject({ status: 'failed', hat: { status: 'failed' } });
    expect(second).not.toHaveBeenCalled();
    expect(await genCount()).toBe(1);
  });

  test('a stale job whose hat is already ready reads back as done with the image intact', async () => {
    const r = await makeHat(args(avatar()), { schedule });
    storageFault.failNextDelete = true;
    await pending!();
    expect(await getStorage().get(`tmp/${r.hat.id}.png`)).not.toBeNull();
    await getRepo().updateJob(r.jobId!, { status: 'running' });
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + JOB_STALE_MS + 1);
    const j = await readJob(r.jobId!, 'd1');
    vi.useRealTimers();
    expect(j.status).toBe('done');
    expect(j.hat.status).toBe('ready');
    expect(j.hat.image).not.toBeNull();
    expect(await getStorage().get(`tmp/${r.hat.id}.png`)).toBeNull();
  });
});

describe('one gift each, fixed hats, rarity', () => {
  const spyMaker = () => {
    const real = mockAI().makers[0]!;
    const fromAvatar = vi.fn(real.fromAvatar);
    const fromWord = vi.fn(real.fromWord);
    setAIForTests({ ...mockAI(), makers: [{ name: 'spy', fromAvatar, fromWord }] });
    return { fromAvatar, fromWord };
  };

  test('one gift per device per page; presets are free; AI makes cost a try', async () => {
    for (let i = 0; i < 4; i++) expect((await makeHat(args({ type: 'preset', id: 'classic' }))).triesLeft).toBe(3);
    const a = await makeHat(args(avatar()), { schedule });
    expect(a.triesLeft).toBe(2);
    await pending!();
    await createGift({ slug, hatId: a.hat.id, giverName: 'Bo', message: '', device: 'd1', ipHash: 'i' });
    await expect(makeHat(args(avatar()), { schedule })).rejects.toMatchObject({ code: 'already_gave', status: 409 });
    await expect(makeHat(args({ type: 'preset', id: 'shiba' }))).rejects.toMatchObject({ code: 'already_gave', status: 409 });
    await expect(makeHat(args(word('好运')))).rejects.toMatchObject({ code: 'already_gave', status: 409 });
    const other = (await createPage({ name: 'Leo', avatar: tealJpeg, device: 'owner2', locale: 'en' })).page.slug;
    const there = await makeHat(args({ type: 'preset', id: 'shiba' }, { slug: other }));
    expect(there).toMatchObject({ jobId: null, triesLeft: TRIES_PER_PAGE, hat: { spec: { id: 'shiba' } } });
  });

  test('already_gave is answered before any try is taken', async () => {
    const p = await makeHat(args({ type: 'preset', id: 'classic' }));
    await createGift({ slug, hatId: p.hat.id, giverName: '', message: '', device: 'd1', ipHash: 'i' });
    const before = await getRepo().countEvents({ kind: 'try', sinceMs: 60_000 });
    await expect(makeHat(args(word('好运')))).rejects.toMatchObject({ code: 'already_gave' });
    expect(await getRepo().countEvents({ kind: 'try', sinceMs: 60_000 })).toBe(before);
  });

  test('the same picture shares one rendered image while each device draws its own tier', async () => {
    const { fromAvatar } = spyMaker();
    const a = await makeHat(args(avatar(), { device: 'A' }), { schedule });
    await pending!();
    const ja = await readJob(a.jobId!, 'A');
    expect(ja.hat.status).toBe('ready');
    const tier = ja.hat.rarity;
    const row = (await getRepo().getHat(a.hat.id))!;
    expect(tier).toBe(rollRarity('avatar', row.sourceHash, 'A'));
    expect(a.hat.rarity).toBe(tier);   // the tier is known when the hat is made, not when the job ends
    const device = Array.from({ length: 100 }, (_, i) => 'B' + i).find(id => rollRarity('avatar', row.sourceHash, id) !== tier)!;
    const b = await makeHat(args(avatar(), { device }), { schedule: () => { throw new Error('must not schedule'); } });
    expect(b.jobId).toBeNull();
    expect(b.hat.status).toBe('ready');
    expect(b.hat.image!.url).toBe(ja.hat.image!.url);
    expect(b.hat.rarity).toBe(rollRarity('avatar', row.sourceHash, device));
    expect(b.hat.rarity).not.toBe(tier);
    expect(b.hat.id).not.toBe(a.hat.id);
    expect(b.triesLeft).toBe(TRIES_PER_PAGE - 1);   // the copy still costs B its try
    expect(fromAvatar).toHaveBeenCalledOnce();
    expect(await genCount()).toBe(1);
    expect((await getRepo().getHat(b.hat.id))!).toMatchObject({ deviceId: device, kind: 'ai', sourceHash: 'copy:' + row.sourceHash, imageKey: row.imageKey });
  });

  test('friend suggestions send the original words and curated palette to the maker exactly once', async () => {
    const { fromWord } = spyMaker();
    const a = await makeHat(args(word('夜猫子'), { device: 'A' }), { schedule });
    await pending!();
    const { hat } = await readJob(a.jobId!, 'A');
    expect(hat).toMatchObject({ status: 'ready', word: '夜猫子', rarity: rollRarity('word', 'word:夜猫子', 'A') });
    expect(fromWord).toHaveBeenCalledWith('夜猫子', expect.any(AbortSignal), expect.objectContaining({
      body: '#493663', brim: '#A99ACA', shape: 'beanie', pattern: 'stars', fixedYarn: false,
    }));
    const b = await makeHat(args(word('夜猫子'), { device: 'B' }));
    expect(b).toMatchObject({ jobId: null, triesLeft: TRIES_PER_PAGE - 1, hat: {
      word: '夜猫子', rarity: rollRarity('word', 'word:夜猫子', 'B'), image: hat.image,
    } });
    expect((await getRepo().getHat(b.hat.id))?.sourceHash).toBe('copy:word-v2:夜猫子');
    expect(fromWord).toHaveBeenCalledOnce();
  });

  test('normalized words share one image and keep a stable tier for each giver', async () => {
    const { fromWord } = spyMaker();
    const a = await makeHat(args(word('好运'), { device: 'A' }), { schedule });
    await pending!();
    const ja = await readJob(a.jobId!, 'A');
    expect(ja.hat).toMatchObject({ status: 'ready', rarity: rollRarity('word', 'word:好运', 'A') });
    const again = await makeHat(args(word(' 好运 '), { device: 'A' }));
    expect(again.hat.rarity).toBe(ja.hat.rarity);
    const b = await makeHat(args(word(' 好运 '), { device: 'B' }), { schedule: () => { throw new Error('must not schedule'); } });
    expect(b).toMatchObject({ jobId: null, hat: { status: 'ready', source: 'word', word: '好运', rarity: rollRarity('word', 'word:好运', 'B'), spec: ja.hat.spec } });
    expect(b.hat.image!.url).toBe(ja.hat.image!.url);
    expect(b.hat.id).not.toBe(a.hat.id);
    expect(fromWord).toHaveBeenCalledOnce();
    expect(await genCount()).toBe(1);
  });

  test('a copy of a copy points at the original, and lookups only ever find originals', async () => {
    const a = await makeHat(args(word('上岸'), { device: 'A' }), { schedule });
    await pending!();
    const b = await makeHat(args(word('上岸'), { device: 'B' }), { schedule: () => { throw new Error('no job'); } });
    const c = await makeHat(args(word('上岸'), { device: 'C' }), { schedule: () => { throw new Error('no job'); } });
    for (const r of [b, c]) expect((await getRepo().getHat(r.hat.id))!.sourceHash).toBe('copy:word:上岸');
    expect((await getRepo().findReadyHats('word:上岸')).map((h) => h.id)).toEqual([a.hat.id]);
    expect(c.hat.word).toBe('上岸');
  });

  test('when several originals are ready, the newest is copied', async () => {
    const repo = getRepo();
    const spec = (await makeHat(args({ type: 'preset', id: 'classic' }))).hat.spec;
    const base = { kind: 'ai', source: 'word', sourceHash: 'word:雪', deviceId: 'x', spec, image: { w: 1, h: 1, ax: 0, ay: 0, bw: 300 }, status: 'ready', rarity: 'R' } as const;
    await repo.createHat({ ...base, imageKey: 'h/old.webp' });
    await new Promise((r) => setTimeout(r, 2));
    await repo.createHat({ ...base, imageKey: 'h/new.webp', rarity: 'SR' });
    const got = await makeHat(args(word('雪')), { schedule: () => { throw new Error('no job'); } });
    expect(got.hat).toMatchObject({ rarity: rollRarity('word', 'word:雪', 'd1'), image: { url: '/img/h/new.webp' } });
  });

  test('a failed model call leaves a tier-N kit hat that can still be given, and a second make is allowed', async () => {
    withMaker(() => Promise.reject(new Error('boom')));
    const a = await makeHat(args(avatar()), { schedule });
    await pending!();
    const j = await readJob(a.jobId!, 'd1');
    expect(j.status).toBe('failed');
    expect(j.hat).toMatchObject({ status: 'failed', rarity: 'N', image: null });
    expect((await getRepo().getHat(a.hat.id))!.rarity).toBe('N');
    setAIForTests(null);
    const again = await makeHat(args(avatar()), { schedule });
    expect(again.jobId).not.toBeNull();   // nothing ready to copy: made afresh
    expect(again.triesLeft).toBe(TRIES_PER_PAGE - 2);
    await pending!();
    expect((await readJob(again.jobId!, 'd1')).hat.status).toBe('ready');
    const gift = await createGift({ slug, hatId: a.hat.id, giverName: 'Bo', message: '', device: 'd1', ipHash: 'i' });
    expect(gift.hat).toMatchObject({ status: 'failed', rarity: 'N' });
  });

  test('a hat given while pending that then fails drops to N, and the page score follows', async () => {
    withMaker(() => Promise.reject(new Error('boom')));
    const r = await makeHat({ ...args(word('雪')), admin: true, rarity: 'SR' }, { schedule });
    await createGift({ slug, hatId: r.hat.id, giverName: '', message: '', device: 'd1', ipHash: 'i' });
    expect((await getRepo().getPageBySlug(slug))!.score).toBe(10);
    await pending!();
    expect((await getRepo().getHat(r.hat.id))!.rarity).toBe('N');
    // the next read of the page shows (and stores) the score the gifts now make
    expect((await getPublicPage(slug))!.score).toBe(1);
    expect((await getRepo().getPageBySlug(slug))!.score).toBe(1);
  });

  test('a copy costs no model call: no moderation, no analysis, no generation', async () => {
    const a = await makeHat(args(avatar(), { device: 'A' }), { schedule });
    await pending!();
    const w = await makeHat(args(word('福'), { device: 'A2' }), { schedule });
    await pending!();
    const analyze = vi.fn();
    const check = vi.fn();
    const make = vi.fn();
    setAIForTests({ ...mockAI(), analyzer: { analyze }, moderator: { check }, makers: [{ name: 'x', fromAvatar: make, fromWord: make }] });
    const analyses = await getRepo().countEvents({ kind: 'analysis', sinceMs: 60_000 });
    const b = await makeHat(args(avatar(), { device: 'B' }), { schedule: () => { throw new Error('no job'); } });
    const c = await makeHat(args(word('福'), { device: 'C' }), { schedule: () => { throw new Error('no job'); } });
    expect(b.hat.image!.url).toBe((await readJob(a.jobId!, 'A')).hat.image!.url);
    expect(c.hat.image!.url).toBe((await readJob(w.jobId!, 'A2')).hat.image!.url);
    expect(analyze).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
    expect(make).not.toHaveBeenCalled();
    expect(await getRepo().countEvents({ kind: 'analysis', sinceMs: 60_000 })).toBe(analyses);
  });

  test('a copy takes the rolled tier of its source, not a stored one (hats from before tiers are stored as N)', async () => {
    const repo = getRepo();
    const spec = (await makeHat(args({ type: 'preset', id: 'classic' }))).hat.spec;
    const old = { kind: 'ai', spec, image: { w: 1, h: 1, ax: 0, ay: 0, bw: 300 }, imageKey: 'h/old.webp', status: 'ready', rarity: 'N', deviceId: 'old' } as const;
    // a picture hat from before Plan 2, under the picture's own content hash
    const first = await makeHat(args(avatar(redJpeg), { device: 'probe' }), { schedule: () => {} });
    const hash = (await repo.getHat(first.hat.id))!.sourceHash;
    await repo.updateHat(first.hat.id, { status: 'failed' });   // keep only the legacy row as the ready original
    const original = await repo.createHat({ ...old, source: 'avatar', sourceHash: hash });
    const got = await makeHat(args(avatar(redJpeg), { device: 'B' }), { schedule: () => { throw new Error('no job'); } });
    expect(got.hat).toMatchObject({ status: 'ready', image: { url: '/img/h/old.webp' }, rarity: rollRarity('avatar', hash, 'B') });
    expect(await repo.getHat(original.id)).toEqual(original);
    expect(got.hat.rarity).not.toBe('N');   // a picture never rolls N
    // and a legacy word hat
    await repo.createHat({ ...old, source: 'word', sourceHash: 'word:旧' });
    const w = await makeHat(args(word('旧'), { device: 'C' }), { schedule: () => { throw new Error('no job'); } });
    expect(w.hat.rarity).toBe(rollRarity('word', 'word:旧', 'C'));
  });

  test('admin: no try limit, no one-gift limit, may set the tier', async () => {
    const made = [];
    for (let i = 0; i < 5; i++) made.push(await makeHat({ ...args(word('管' + i)), admin: true, rarity: 'UR' }, { schedule: () => {} }));
    expect(made.map((m) => m.hat.rarity)).toEqual(['UR', 'UR', 'UR', 'UR', 'UR']);
    expect(made.every((m) => m.jobId !== null)).toBe(true);
    await createGift({ slug, hatId: made[0]!.hat.id, giverName: '', message: '', device: 'd1', ipHash: 'i', admin: true });
    const sixth = await makeHat({ ...args(word('管5')), admin: true, rarity: 'SSR' }, { schedule });
    expect(sixth.hat.rarity).toBe('SSR');
    expect((await createGift({ slug, hatId: sixth.hat.id, giverName: '', message: '', device: 'd1', ipHash: 'i', admin: true })).hat.rarity).toBe('SSR');
    // the same field from anyone else is ignored
    const plain = await makeHat({ ...args(word('平'), { device: 'd2' }), rarity: 'UR' }, { schedule: () => {} });
    expect(plain.hat.rarity).toBe(rollRarity('word', 'word:平', 'd2'));
    const plainPreset = await makeHat({ ...args({ type: 'preset', id: 'gold' }, { device: 'd3' }), rarity: 'UR' });
    expect(plainPreset.hat.rarity).toBe('N');
  });

  test.each([true, false])('an operator override stays isolated even if it matches their roll (%s)', async (match) => {
    const rolled = rollRarity('word', 'word:试', 'd1');
    const forced = match ? rolled : rolled === 'UR' ? 'SSR' : 'UR';
    const a = await makeHat({ ...args(word('试')), admin: true, rarity: forced }, { schedule });
    await pending!();
    expect((await readJob(a.jobId!, 'd1')).hat).toMatchObject({ status: 'ready', rarity: forced, word: '试' });
    const b = await makeHat(args(word('试'), { device: 'd2' }), { schedule: () => {} });
    expect(b.jobId).not.toBeNull();
    expect(b.hat.rarity).toBe(rollRarity('word', 'word:试', 'd2'));
  });

  test('the owner cannot give a hat to their own page; the operator can', async () => {
    await expect(makeHat(args({ type: 'preset', id: 'classic' }, { device: 'owner' }))).rejects.toMatchObject({ code: 'forbidden', status: 403 });
    await expect(makeHat(args(word('好运'), { device: 'owner' }))).rejects.toMatchObject({ code: 'forbidden', status: 403 });
    expect(await getRepo().countEvents({ kind: 'try', sinceMs: 60_000 })).toBe(0);
    const own = await makeHat({ ...args({ type: 'preset', id: 'classic' }, { device: 'owner' }), admin: true });
    expect(own.hat.status).toBe('ready');
  });
});
