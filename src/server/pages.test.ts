import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { COST_ANALYSIS, IP_PAGES_PER_HOUR } from '@/shared/limits';
import type { Analysis, PublicGift } from '@/shared/types';
import { setAIForTests } from './ai';
import { mockAI } from './ai/mock';
import { AppError } from './errors';
import { createGift, removeGift } from './gifts';
import { makeHat } from './hats';
import { analyzeOrNeutral, createPage, deletePage, getPublicPage, isSlug, newSlug, resetPercentileCache } from './pages';
import { toPublicHat, toPublicPage } from './public';
import { getRepo, resetMemoryRepo } from './repo';
import { DuplicateError, type HatRow, type PageRow } from './repo/types';
import { getStorage, resetMemoryStorage } from './storage';

const okAnalysis: Analysis = { v: 1, subject: 'cartoon', hasHead: true, eyeLineY: 0.58, headLeftX: 0.22, headRightX: 0.78, tiltDeg: 0, traits: 'cat', flagged: false, flagReason: '' };
let tealJpeg: Buffer;
const analyzerMock = vi.fn<(png: Uint8Array) => Promise<Analysis>>();
const moderatorMock = vi.fn<(i: { text?: string; png?: Uint8Array }) => Promise<{ ok: boolean; reason?: string }>>();
let warn: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  tealJpeg = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});

beforeEach(() => {
  resetMemoryRepo();
  resetMemoryStorage();
  analyzerMock.mockReset().mockResolvedValue(okAnalysis);
  moderatorMock.mockReset().mockResolvedValue({ ok: true });
  const m = mockAI();
  setAIForTests({ ...m, analyzer: { analyze: analyzerMock }, moderator: { check: moderatorMock } });
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

describe('createPage', () => {
  test('create → public page with anchor, palette, only the owner\'s own hat', async () => {
    const { page, ownerToken } = await createPage({ name: '  小满 ', avatar: tealJpeg, device: 'd1', locale: 'zh-CN' });
    expect(page.name).toBe('小满');
    expect(page.slug).toMatch(/^[2-9a-hj-km-np-z]{10}$/);
    expect(page.avatarUrl).toMatch(/^\/img\/a\/[0-9a-f]{64}\.webp$/);
    expect(page.anchor).toMatchObject({ corner: false });
    expect(page.palette.xmas).toBe('#D8404F');
    expect(page.gifts.map((g) => g.self)).toEqual([true]);
    expect(page.giftCount).toBe(0);
    expect(ownerToken.length).toBeGreaterThanOrEqual(32);
    const row = (await getRepo().getPageBySlug(page.slug))!;
    expect(row.ownerTokenHash).not.toContain(ownerToken);
    expect(row.locale).toBe('zh-CN');
    expect(await getStorage().get(row.avatarKey)).not.toBeNull();
    expect(JSON.stringify(page)).not.toMatch(/ownerTokenHash|deviceId|analysis/);
  });

  test('empty name, flagged avatar, bad image', async () => {
    await expect(createPage({ name: ' ​ ', avatar: tealJpeg, device: 'd', locale: 'en' })).rejects.toMatchObject({ code: 'bad_input', status: 400 });
    analyzerMock.mockResolvedValueOnce({ ...okAnalysis, flagged: true });
    await expect(createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' })).rejects.toMatchObject({ code: 'blocked', status: 422 });
    await expect(createPage({ name: 'a', avatar: Buffer.from('x'), device: 'd', locale: 'en' })).rejects.toMatchObject({ code: 'bad_image' });
  });

  test('the name is moderated together with the picture, in one call', async () => {
    await createPage({ name: ' Ada ', avatar: tealJpeg, device: 'd', locale: 'en' });
    expect(moderatorMock).toHaveBeenCalledOnce();
    expect(moderatorMock).toHaveBeenCalledWith({ text: 'Ada', png: expect.any(Uint8Array) }, expect.any(AbortSignal));
  });

  test('a blocked name is refused (the mock moderator behind the blocklist)', async () => {
    setAIForTests(null);
    await expect(createPage({ name: 'BLOCKME', avatar: tealJpeg, device: 'd', locale: 'en' })).rejects.toMatchObject({ code: 'blocked', status: 422 });
    expect(await getRepo().countEvents({ kind: 'page', sinceMs: 1e9 })).toBe(0);
  });

  test('moderator refusal blocks and stores nothing', async () => {
    moderatorMock.mockResolvedValueOnce({ ok: false, reason: 'no' });
    await expect(createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' })).rejects.toMatchObject({ code: 'blocked', status: 422 });
    expect(await getRepo().countEvents({ kind: 'page', sinceMs: 1e9 })).toBe(0);
    expect(await getStorage().get(`a/${'0'.repeat(64)}.webp`)).toBeNull();
  });

  test('moderation fails closed when the moderator throws', async () => {
    moderatorMock.mockRejectedValueOnce(new AppError('moderation_unavailable', 503));
    await expect(createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' })).rejects.toMatchObject({ code: 'moderation_unavailable', status: 503 });
  });

  test('analyzer failure retries once, then falls back to a neutral analysis', async () => {
    analyzerMock.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(okAnalysis);
    const first = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    expect(analyzerMock).toHaveBeenCalledTimes(2);
    expect(first.page.anchor.corner).toBe(false);

    analyzerMock.mockReset().mockRejectedValue(new Error('boom'));
    const second = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    expect(analyzerMock).toHaveBeenCalledTimes(2);
    expect(second.page.anchor.corner).toBe(true);
    expect(warn).toHaveBeenCalledWith('analysis fell back to neutral', { error: 'Error' });
    expect((await getRepo().getPageBySlug(second.page.slug))!.analysis).toMatchObject({ hasHead: false, flagged: false, subject: 'other' });
  });

  test('analyzeOrNeutral returns the analysis when it works', async () => {
    expect(await analyzeOrNeutral(new Uint8Array(1), { device: 'd' })).toEqual(okAnalysis);
  });

  test('every analyzer call is recorded as spend, a retry too', async () => {
    const repo = getRepo();
    await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en', ipHash: 'ip' });
    expect(await repo.countEvents({ kind: 'analysis', deviceId: 'd', ipHash: 'ip', sinceMs: 60_000 })).toBe(1);
    expect(await repo.sumCost(60_000)).toBeCloseTo(COST_ANALYSIS);
    analyzerMock.mockRejectedValueOnce(new Error('boom'));
    await createPage({ name: 'a', avatar: tealJpeg, device: 'd2', locale: 'en' });
    expect(await repo.countEvents({ kind: 'analysis', deviceId: 'd2', sinceMs: 60_000 })).toBe(2);
    expect(await repo.sumCost(60_000)).toBeCloseTo(3 * COST_ANALYSIS);
  });

  test('budget spent: the page is still made, with the neutral analysis and no model call (moderation still runs)', async () => {
    await getRepo().addEvent({ kind: 'gen', deviceId: 'x', ipHash: 'x', costUsd: 30 });
    const { page } = await createPage({ name: '小满', avatar: tealJpeg, device: 'd', locale: 'zh-CN', ipHash: 'ip' });
    expect(analyzerMock).not.toHaveBeenCalled();
    expect(moderatorMock).toHaveBeenCalledTimes(1);
    expect(page.anchor.corner).toBe(true);
    expect(warn).toHaveBeenCalledWith('analysis skipped', { reason: 'budget' });
    expect(await getRepo().countEvents({ kind: 'analysis', sinceMs: 60_000 })).toBe(0);
    expect(await getRepo().sumCost(60_000)).toBeCloseTo(30);
  });

  test('an admission that fails (database error): the neutral analysis, the page is still made', async () => {
    const repo = getRepo();
    vi.spyOn(repo, 'admit').mockRejectedValueOnce(new Error('db down'));
    const { page } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    expect(analyzerMock).not.toHaveBeenCalled();
    expect(page.anchor.corner).toBe(true);
    expect(warn).toHaveBeenCalledWith('analysis admission failed', { error: 'Error' });
  });

  test('invalid locale falls back to en', async () => {
    const { page } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'x; drop' });
    expect((await getRepo().getPageBySlug(page.slug))!.locale).toBe('en');
  });

  test('IP cap counts attempts and is checked before any image or AI work', async () => {
    const repo = getRepo();
    for (let i = 0; i < IP_PAGES_PER_HOUR; i++) await repo.addEvent({ kind: 'page_try', ipHash: 'ip1' });
    await expect(createPage({ name: 'a', avatar: Buffer.from('x'), device: 'd', locale: 'en', ipHash: 'ip1' })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(analyzerMock).not.toHaveBeenCalled();
    expect(moderatorMock).not.toHaveBeenCalled();
    expect(await repo.countEvents({ kind: 'page_try', ipHash: 'ip1', sinceMs: 60_000 })).toBe(IP_PAGES_PER_HOUR);   // a refused attempt is not written
    expect(warn).toHaveBeenCalledWith('rate limited', { rule: 'ip_pages', ip: 'ip1' });
    // another IP is unaffected, and success records the event
    const { page } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en', ipHash: 'ip2' });
    expect(await repo.countEvents({ kind: 'page', ipHash: 'ip2', pageId: (await repo.getPageBySlug(page.slug))!.id, sinceMs: 60_000 })).toBe(1);
  });

  test('the IP cap holds under a burst: with 2 attempts left, 10 parallel attempts get 2 through', async () => {
    const repo = getRepo();
    for (let i = 0; i < IP_PAGES_PER_HOUR - 2; i++) await repo.addEvent({ kind: 'page_try', ipHash: 'ip-burst' });
    const got = await Promise.allSettled(Array.from({ length: 10 }, () => createPage({ name: 'a', avatar: Buffer.from('x'), device: 'd', locale: 'en', ipHash: 'ip-burst' })));
    const codes = got.map((r) => (r.status === 'rejected' ? (r.reason as { code: string }).code : 'ok'));
    expect(codes.filter((c) => c === 'bad_image')).toHaveLength(2);
    expect(codes.filter((c) => c === 'rate_limited')).toHaveLength(8);
  });

  test('failed and blocked attempts count toward the IP cap', async () => {
    const repo = getRepo();
    await expect(createPage({ name: 'a', avatar: Buffer.from('x'), device: 'd', locale: 'en', ipHash: 'ip3' })).rejects.toMatchObject({ code: 'bad_image' });
    moderatorMock.mockResolvedValueOnce({ ok: false });
    await expect(createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en', ipHash: 'ip3' })).rejects.toMatchObject({ code: 'blocked' });
    await expect(createPage({ name: ' ', avatar: tealJpeg, device: 'd', locale: 'en', ipHash: 'ip3' })).rejects.toMatchObject({ code: 'bad_input' });
    expect(await repo.countEvents({ kind: 'page_try', ipHash: 'ip3', sinceMs: 60_000 })).toBe(3);
    expect(await repo.countEvents({ kind: 'page', ipHash: 'ip3', sinceMs: 60_000 })).toBe(0);
  });

  test('the page event after creation is best-effort: a failure is logged, the page is made', async () => {
    const repo = getRepo();
    const real = repo.addEvent.bind(repo);
    vi.spyOn(repo, 'addEvent').mockImplementation(async (e) => { if (e.kind === 'page') throw new Error('events down'); return real(e); });
    const { page } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    expect(await getPublicPage(page.slug)).not.toBeNull();
    expect(warn).toHaveBeenCalledWith('page event failed', { page: page.slug, error: 'Error' });
  });
});

describe('the owner\'s own hat, ref, score and percentile', () => {
  beforeEach(() => { resetPercentileCache(); });

  test('creating a page gives the owner a worn classic hat that is not a friend', async () => {
    const { page } = await createPage({ name: 'Mia', avatar: tealJpeg, device: 'own', locale: 'en' });
    expect(page.gifts).toHaveLength(1);
    const self = page.gifts[0]!;
    expect(self).toMatchObject({ self: true, giverName: '', message: '', hat: { spec: { id: 'classic' }, source: 'preset', rarity: 'N', status: 'ready' } });
    expect(page.worn).toEqual([self.id]);
    expect(page).toMatchObject({ giftCount: 0, score: 0, percentile: null, viewer: { gave: null, triesLeft: 3, admin: false } });
    // the same on a later read, and the hat belongs to the owner's device
    const again = (await getPublicPage(page.slug, { device: 'own', admin: false }))!;
    expect(again).toMatchObject({ giftCount: 0, score: 0, worn: [self.id], viewer: { gave: null } });
    expect((await getRepo().getHat(self.hat.id))!.deviceId).toBe('own');
  });

  test('a failure while adding the owner\'s hat is logged and the page is still made', async () => {
    const err = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(getRepo(), 'createGift').mockRejectedValue(new Error('db down'));
    const { page } = await createPage({ name: 'Mia', avatar: tealJpeg, device: 'own', locale: 'en' });
    expect(page.gifts).toEqual([]);
    expect(await getPublicPage(page.slug)).not.toBeNull();
    expect(err).toHaveBeenCalledOnce();
  });

  test('ref is stored when it has the shape of a slug, otherwise null without an error', async () => {
    const ref = async (r: string | undefined) => {
      const { page } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en', ref: r });
      return (await getRepo().getPageBySlug(page.slug))!.ref;
    };
    expect(await ref('abc2345')).toBe('abc2345');
    expect(await ref('abcdefghjk')).toBe('abcdefghjk');
    for (const bad of [undefined, '', 'nope', 'ABC2345', 'abc1345', 'x'.repeat(100), '../2345']) expect(await ref(bad)).toBeNull();
  });

  test('score and percentile follow gifts', async () => {
    const a = await createPage({ name: 'A', avatar: tealJpeg, device: 'oa', locale: 'en' });
    const b = await createPage({ name: 'B', avatar: tealJpeg, device: 'ob', locale: 'en' });
    const repo = getRepo();
    const spec = (await makeHat({ slug: a.page.slug, source: { type: 'preset', id: 'classic' }, device: 'x', ipHash: 'i' })).hat.spec;
    const ssr = await repo.createHat({ kind: 'ai', source: 'avatar', sourceHash: 'copy:h', deviceId: 'f', spec, imageKey: null, image: null, status: 'ready', rarity: 'SSR' });
    const gift = await createGift({ slug: a.page.slug, hatId: ssr.id, giverName: 'Bo', message: '', device: 'f', ipHash: 'i' });
    const pa = (await getPublicPage(a.page.slug))!;
    expect(pa.score).toBe(40);
    expect(typeof pa.percentile).toBe('number');
    expect(pa.percentile).toBe(0);   // the only scored page: nobody below it
    expect((await getPublicPage(b.page.slug))!).toMatchObject({ score: 0, percentile: null });
    await removeGift({ slug: a.page.slug, giftId: gift.id, ownerToken: a.ownerToken });
    expect((await getPublicPage(a.page.slug))!).toMatchObject({ score: 0, percentile: null });
  });

  /** A friend gift of the given tier on the page (made straight in the repo). */
  const giftOf = async (slug: string, rarity: 'R' | 'SR' | 'SSR', device = 'f') => {
    const repo = getRepo();
    const spec = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: device + 'x', ipHash: 'i' })).hat.spec;
    const hat = await repo.createHat({ kind: 'ai', source: 'avatar', sourceHash: 'copy:h' + rarity, deviceId: device, spec, imageKey: null, image: null, status: 'ready', rarity });
    return createGift({ slug, hatId: hat.id, giverName: '', message: '', device, ipHash: 'i' });
  };

  test.each([0, 30, 100])('five visitors can refresh %i gifts without per-hat reads or a separate count', async (size) => {
    const { page } = await createPage({ name: '小满', avatar: tealJpeg, device: 'owner', locale: 'zh-CN' });
    const repo = getRepo();
    const row = (await repo.getPageBySlug(page.slug))!;
    const spec = page.gifts[0].hat.spec;
    for (let i = 0; i < size; i++) {
      const deviceId = 'giver-' + i;
      const hat = await repo.createHat({ kind: 'kit', source: 'preset', sourceHash: 'preset:classic',
        deviceId, spec, imageKey: null, image: null, status: 'ready', rarity: 'N' });
      await repo.createGift({ pageId: row.id, hatId: hat.id, giverName: '阿柴', message: '圣诞快乐', deviceId, self: false }, 100, true);
    }
    await getPublicPage(page.slug); // Warm the percentile cache before the concurrent refreshes.
    const probes = (['getPageBySlug', 'listGifts', 'getHatsByIds', 'findGiftByDevice', 'countEvents',
      'getHat', 'countVisibleGifts', 'percentile'] as const).map(method => vi.spyOn(repo, method));
    const refresh = () => Promise.all(Array.from({ length: 5 }, (_, i) =>
      getPublicPage(page.slug, { device: 'visitor-' + i, admin: false })));
    const sample = await refresh();
    expect(sample.map(p => p?.giftCount)).toEqual(Array(5).fill(size));
    expect(probes.map(spy => spy.mock.calls.length)).toEqual([5, 5, 5, 5, 5, 0, 0, 0]);
    if (process.env.PROFILE_PAGE_READS === '1') {
      vi.restoreAllMocks();
      const elapsed = [];
      for (let i = 0; i < 21; i++) {
        const start = performance.now();
        await refresh();
        elapsed.push(performance.now() - start);
      }
      console.log({ size, bytes: Buffer.byteLength(JSON.stringify(sample[0])), fiveReadsMedianMs: elapsed.sort((a, b) => a - b)[10].toFixed(3) });
    }
  });

  test('the percentile is read once per score value within a minute, then again', async () => {
    const a = await createPage({ name: 'A', avatar: tealJpeg, device: 'oa', locale: 'en' });
    const repo = getRepo();
    await giftOf(a.page.slug, 'R');
    const spy = vi.spyOn(repo, 'percentile');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await getPublicPage(a.page.slug);
      await getPublicPage(a.page.slug);
      expect(spy).toHaveBeenCalledTimes(1);
      vi.setSystemTime(Date.now() + 61_000);
      await getPublicPage(a.page.slug);
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a percentile failure is logged and the page still reads (percentile null)', async () => {
    const a = await createPage({ name: 'A', avatar: tealJpeg, device: 'oa', locale: 'en' });
    const repo = getRepo();
    await giftOf(a.page.slug, 'SR');
    vi.spyOn(repo, 'percentile').mockRejectedValue(new Error('db down'));
    expect((await getPublicPage(a.page.slug))!).toMatchObject({ score: 10, percentile: null });
    expect(warn).toHaveBeenCalledWith('percentile failed', { error: 'Error' });
  });

  test('a stored score that drifted is repaired by one read (returned and stored); the percentile uses the repaired score', async () => {
    const a = await createPage({ name: 'A', avatar: tealJpeg, device: 'oa', locale: 'en' });
    const repo = getRepo();
    await giftOf(a.page.slug, 'SSR');
    const id = (await repo.getPageBySlug(a.page.slug))!.id;
    await repo.setPageScore(id, 999);
    const percentile = vi.spyOn(repo, 'percentile');
    const page = (await getPublicPage(a.page.slug))!;
    expect(page.score).toBe(40);
    expect((await repo.getPageBySlug(a.page.slug))!.score).toBe(40);
    expect(percentile).toHaveBeenCalledWith(40);
    // a correct stored score is not written again
    const set = vi.spyOn(repo, 'refreshPageScore');
    await getPublicPage(a.page.slug);
    expect(set).not.toHaveBeenCalled();
  });

  test('a failed repair write is logged and the read still answers with the computed score', async () => {
    const a = await createPage({ name: 'A', avatar: tealJpeg, device: 'oa', locale: 'en' });
    const repo = getRepo();
    await giftOf(a.page.slug, 'R');
    const id = (await repo.getPageBySlug(a.page.slug))!.id;
    await repo.setPageScore(id, 0);
    vi.spyOn(repo, 'refreshPageScore').mockRejectedValue(new Error('db down'));
    expect((await getPublicPage(a.page.slug))!.score).toBe(3);
    expect(warn).toHaveBeenCalledWith('score update failed', { page: id, error: 'Error' });
  });
});

describe('createPage slug retry', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  test('retries once with a new slug after a DuplicateError', async () => {
    const repo = getRepo();
    const real = repo.createPage.bind(repo);
    const spy = vi.spyOn(repo, 'createPage').mockRejectedValueOnce(new DuplicateError('duplicate slug')).mockImplementation(real);
    const { page } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    expect(page.slug).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0]![0].slug).not.toBe(spy.mock.calls[1]![0].slug);
  });
  test('does not retry on any other error', async () => {
    const repo = getRepo();
    const err = new Error('db down');
    const spy = vi.spyOn(repo, 'createPage').mockRejectedValue(err);
    await expect(createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' })).rejects.toBe(err);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('deletePage', () => {
  test('delete needs the owner token, and removes the picture', async () => {
    const { page, ownerToken } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    const key = page.avatarUrl.replace(/^\/img\//, '');
    await expect(deletePage(page.slug, 'wrong')).rejects.toMatchObject({ code: 'forbidden', status: 403 });
    expect(await getStorage().get(key)).not.toBeNull();
    await deletePage(page.slug, ownerToken);
    expect(await getPublicPage(page.slug)).toBeNull();
    expect(await getStorage().get(key)).toBeNull();
  });

  test('two pages from the same picture get their own avatar objects', async () => {
    const a = await createPage({ name: 'Ad', avatar: tealJpeg, device: 'd', locale: 'en' });
    const b = await createPage({ name: 'Ada', avatar: tealJpeg, device: 'd', locale: 'en' });
    expect(a.page.avatarUrl).not.toBe(b.page.avatarUrl);
    for (const p of [a.page, b.page]) {
      expect(p.avatarUrl).toMatch(/^\/img\/a\/[0-9a-f]{64}\.webp$/);
      expect(await getStorage().get(p.avatarUrl.replace(/^\/img\//, ''))).not.toBeNull();
    }
  });

  test('deleting one page leaves the other page\'s avatar intact', async () => {
    const a = await createPage({ name: 'Ad', avatar: tealJpeg, device: 'd', locale: 'en' });
    const b = await createPage({ name: 'Ada', avatar: tealJpeg, device: 'd', locale: 'en' });
    await deletePage(a.page.slug, a.ownerToken);
    expect(await getStorage().get(a.page.avatarUrl.replace(/^\/img\//, ''))).toBeNull();
    expect(await getStorage().get(b.page.avatarUrl.replace(/^\/img\//, ''))).not.toBeNull();
    expect((await getPublicPage(b.page.slug))?.avatarUrl).toBe(b.page.avatarUrl);
  });

  test('a failed picture delete is logged; the page is still deleted', async () => {
    const { page, ownerToken } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    const storage = await import('./storage');
    const real = storage.getStorage();
    vi.spyOn(storage, 'getStorage').mockReturnValue({ ...real, delete: async () => { throw new Error('storage down'); } });
    await deletePage(page.slug, ownerToken);
    expect(await getPublicPage(page.slug)).toBeNull();
    expect(warn).toHaveBeenCalledWith('avatar delete failed', { page: page.slug, error: 'Error' });
  });

  test('deleting a page deletes its gifts (names and messages) and blanks the page row; the hats stay', async () => {
    const repo = getRepo();
    const { page, ownerToken } = await createPage({ name: '小满', avatar: tealJpeg, device: 'owner', locale: 'zh-CN' });
    const made = await makeHat({ slug: page.slug, source: { type: 'preset', id: 'shiba' }, device: 'friend', ipHash: 'i' });
    const gift = await createGift({ slug: page.slug, hatId: made.hat.id, giverName: '阿柴', message: '圣诞快乐', device: 'friend', ipHash: 'i' });
    const self = page.gifts[0]!;
    await repo.addReport(gift.id, 'v', 'ip');
    const erase = vi.spyOn(repo, 'erasePage');
    await deletePage(page.slug, ownerToken);
    expect(await getPublicPage(page.slug)).toBeNull();
    expect(await repo.getGift(gift.id)).toBeNull();
    expect(await repo.getGift(self.id)).toBeNull();
    expect(await repo.getHat(made.hat.id)).not.toBeNull();                   // the giver's hat stays
    expect(await repo.getHat(self.hat.id)).not.toBeNull();
    const row = await erase.mock.results[0]!.value as PageRow;
    expect(row).toMatchObject({ name: '', worn: null, score: 0, ref: null, analysis: { subject: 'other', traits: '', hasHead: false } });
    expect(row.deletedAt).not.toBeNull();
  });

  test('the page row is marked deleted first, then the gifts go, then the picture; from the first step the picture is no longer served', async () => {
    const repo = getRepo();
    const { page, ownerToken } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    const key = page.avatarUrl.replace(/^\/img\//, '');
    const order: string[] = [];
    const storage = await import('./storage');
    const real = storage.getStorage();
    const erase = repo.erasePage.bind(repo), gifts = repo.deletePageGifts.bind(repo);
    vi.spyOn(repo, 'erasePage').mockImplementation(async (id, a) => { order.push('page'); return erase(id, a); });
    vi.spyOn(repo, 'deletePageGifts').mockImplementation(async (id) => {
      order.push('gifts');
      expect(await repo.isLiveAvatar(key)).toBe(false);                     // the file is still there, but /img refuses it
      expect(await real.get(key)).not.toBeNull();
      return gifts(id);
    });
    vi.spyOn(storage, 'getStorage').mockReturnValue({ ...real, delete: async (k: string) => { order.push('picture'); return real.delete(k); } });
    await deletePage(page.slug, ownerToken);
    expect(order).toEqual(['page', 'gifts', 'picture']);
    expect(await real.get(key)).toBeNull();
  });

  test('a page row that cannot be marked deleted fails the delete and touches nothing else', async () => {
    const repo = getRepo();
    const { page, ownerToken } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    vi.spyOn(repo, 'erasePage').mockRejectedValue(new Error('db down'));
    const gifts = vi.spyOn(repo, 'deletePageGifts');
    await expect(deletePage(page.slug, ownerToken)).rejects.toThrow('db down');
    expect(gifts).not.toHaveBeenCalled();
    expect(await getStorage().get(page.avatarUrl.replace(/^\/img\//, ''))).not.toBeNull();
    expect(await getPublicPage(page.slug)).not.toBeNull();
  });

  test('a failed gift delete is logged; the page is still deleted and blanked', async () => {
    const repo = getRepo();
    const { page, ownerToken } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    vi.spyOn(repo, 'deletePageGifts').mockRejectedValue(new Error('db down'));
    const erase = vi.spyOn(repo, 'erasePage');
    await deletePage(page.slug, ownerToken);
    expect(await getPublicPage(page.slug)).toBeNull();
    expect(erase).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('gift delete failed', { page: page.slug, error: 'Error' });
  });

  test('unknown slug is not_found', async () => {
    await expect(deletePage('zzzzzzz', 'x')).rejects.toMatchObject({ code: 'not_found', status: 404 });
  });
});

test('newSlug: 10 characters from the 31-letter alphabet', () => {
  for (let i = 0; i < 50; i++) expect(newSlug()).toMatch(/^[2-9a-hj-km-np-z]{10}$/);
});

describe('slug shape', () => {
  test('isSlug accepts 7 (older pages) and 10 characters of the alphabet, nothing else', () => {
    for (const ok of ['abc2345', 'abcdefghjk', newSlug()]) expect(isSlug(ok)).toBe(true);
    for (const bad of ['', 'abc234', 'abc23456', 'abc234567', 'abcdefghjkm', 'ABC2345', 'abc1345', 'abco345', 'abcl345', 'abc 345', '../2345', 'abc2345\n']) expect(isSlug(bad)).toBe(false);
  });

  test('an existing 7-character page keeps working', async () => {
    const repo = getRepo();
    const { page } = await createPage({ name: 'a', avatar: tealJpeg, device: 'd', locale: 'en' });
    const row = (await repo.getPageBySlug(page.slug))!;
    await repo.createPage({ ...row, slug: 'abc2345' });
    expect((await getPublicPage('abc2345'))!.slug).toBe('abc2345');
  });

  test('a malformed slug is not found without a database query', async () => {
    const spy = vi.spyOn(getRepo(), 'getPageBySlug');
    for (const bad of ['zzzzzz', 'ZZZZZZZ', 'abcdefghjkmn', '%2e%2e', 'x'.repeat(200)]) {
      expect(await getPublicPage(bad)).toBeNull();
      await expect(deletePage(bad, 'x')).rejects.toMatchObject({ code: 'not_found', status: 404 });
    }
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('public mapping', () => {
  const analysis = okAnalysis;
  const base: PageRow = {
    id: 'p', slug: 'abcdefg', ownerTokenHash: 'h', deviceId: 'd', name: 'N', avatarKey: 'a/x.webp', analysis,
    palette: {} as PageRow['palette'], anchor: { x: 0, y: 0, w: 0, tilt: 0, corner: true }, worn: null, locale: 'en', score: 0, ref: null, createdAt: '', deletedAt: null,
  };
  const gift = (id: string): PublicGift => ({ id, hat: { id: 'h' + id, spec: {} as PublicGift['hat']['spec'], image: null, status: 'ready', source: 'preset', rarity: 'N' }, giverName: 'g', message: '', createdAt: '', self: false });
  const extra = { percentile: null, viewer: { gave: null, triesLeft: 3, admin: false } };
  const gifts = ['g1', 'g2', 'g3', 'g4', 'g5'].map(gift);

  test('worn defaults to the last MAX_WORN gifts, oldest to newest', () => {
    const p = toPublicPage(base, gifts, 5, extra);
    expect(p.worn).toEqual(['g3', 'g4', 'g5']);
    expect(p.giftCount).toBe(5);
    expect(p.avatarUrl).toBe('/img/a/x.webp');
    expect(Object.keys(p)).not.toContain('ownerTokenHash');
  });

  test('score, percentile and viewer come through; the self gift is the oldest and worn by default when few friends gave', () => {
    const viewer = { gave: 'g2', triesLeft: 1, admin: true };
    const self = { ...gift('s'), self: true };
    const p = toPublicPage({ ...base, score: 7 }, [self, gift('g1')], 1, { percentile: 0.5, viewer });
    expect(p).toMatchObject({ score: 7, percentile: 0.5, viewer, giftCount: 1, worn: ['s', 'g1'] });
    expect(p.gifts[0]!.self).toBe(true);
  });

  test('public portrait rechecks all references if a gift disappears between reads', () => {
    const main = crypto.randomUUID(), missing = crypto.randomUUID();
    const display = { main, featured: [main, missing], fit: null };
    expect(toPublicPage({ ...base, display }, [gift(main)], 1, extra).display).toEqual({ ...display, featured: [main] });
    expect(toPublicPage({ ...base, display }, [], 0, extra).display).toBeNull();
    expect(toPublicPage(base, [], 0, extra).display).toBeNull();
  });

  test('explicit worn is filtered to existing gifts', () => {
    expect(toPublicPage({ ...base, worn: ['g2', 'gone', 'g1'] }, gifts, 5, extra).worn).toEqual(['g2', 'g1']);
    expect(toPublicPage({ ...base, worn: [] }, gifts, 5, extra).worn).toEqual([]);
  });

  test('toPublicHat maps blocked to failed and builds the image url', () => {
    const hat: HatRow = { id: 'h', kind: 'ai', source: 'avatar', sourceHash: 's', deviceId: 'd', spec: {} as HatRow['spec'], imageKey: 'h/abc.webp', image: { w: 1, h: 2, ax: 3, ay: 4, bw: 5 }, status: 'blocked', rarity: 'SR', createdAt: '' };
    expect(toPublicHat(hat)).toMatchObject({ rarity: 'SR', status: 'failed', image: { url: '/img/h/abc.webp', w: 1 } });
    expect(toPublicHat({ ...hat, imageKey: null }).image).toBeNull();
    expect(toPublicHat({ ...hat, image: null }).image).toBeNull();
  });

  test('toPublicHat says where the hat came from, and the word for word hats', () => {
    const hat: HatRow = { id: 'h', kind: 'kit', source: 'word', sourceHash: 'word:暴富', deviceId: 'd', spec: {} as HatRow['spec'], imageKey: null, image: null, status: 'pending', rarity: 'N', createdAt: '' };
    expect(toPublicHat(hat)).toMatchObject({ source: 'word', word: '暴富' });
    expect(toPublicHat({ ...hat, sourceHash: 'wordcopy:上岸' })).toMatchObject({ source: 'word', word: '上岸' });
    const avatarHat = toPublicHat({ ...hat, source: 'avatar', sourceHash: 'abc123' });
    expect(avatarHat.source).toBe('avatar');
    expect(avatarHat).not.toHaveProperty('word');
    const preset = toPublicHat({ ...hat, source: 'preset', sourceHash: 'preset:gold' });
    expect(preset.source).toBe('preset');
    expect(preset).not.toHaveProperty('word');
  });
});

test('an expired analysis window never reserves another call', async () => {
  const reserve = vi.spyOn(getRepo(), 'admit');
  expect((await analyzeOrNeutral(tealJpeg, { device: 'slow' }, Date.now() - 1)).hasHead).toBe(false);
  expect(reserve).not.toHaveBeenCalled();
  expect(analyzerMock).not.toHaveBeenCalled();
});

test('failed creation clears an unreferenced upload but never an ambiguous live avatar', async () => {
  const repo = getRepo();
  const storage = await import('./storage');
  const real = storage.getStorage();
  const dropped = vi.spyOn(real, 'delete');
  vi.spyOn(storage, 'getStorage').mockReturnValue(real);
  const input = { name: '小满', device: 'new', locale: 'zh-CN', avatar: tealJpeg };
  vi.spyOn(repo, 'createPage').mockRejectedValue(new Error('database offline'));
  await expect(createPage(input)).rejects.toThrow('database offline');
  expect(dropped).toHaveBeenCalledOnce();
  vi.spyOn(repo, 'isLiveAvatar').mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('no reply'));
  await expect(createPage(input)).rejects.toThrow('database offline');
  await expect(createPage(input)).rejects.toThrow('database offline');
  expect(dropped).toHaveBeenCalledOnce();
});
