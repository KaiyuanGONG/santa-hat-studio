import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { IP_GIFTS_PER_PAGE_PER_DAY, IP_REPORTS_PER_HOUR, JOB_STALE_MS, PAGE_MAX_GIFTS } from '@/shared/limits';
import { setAIForTests } from './ai';
import { mockAI } from './ai/mock';
import { AppError } from './errors';
import { createGift, removeGift, reportGift } from './gifts';
import { makeHat } from './hats';
import { createPage, deletePage, getPublicPage } from './pages';
import { getRepo, resetMemoryRepo } from './repo';
import { resetMemoryStorage } from './storage';

let jpeg: Buffer;
let slug: string;
let ownerToken: string;
let warn: ReturnType<typeof vi.spyOn>;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});
beforeEach(async () => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
  const made = await createPage({ name: 'Mia', avatar: jpeg, device: 'owner', locale: 'en' });
  slug = made.page.slug;
  ownerToken = made.ownerToken;
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});   // the deliberate operator warnings
});
afterEach(() => { vi.restoreAllMocks(); });

const presetHat = async (device: string) =>
  (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device, ipHash: 'i' })).hat.id;
const give = async (o: Partial<{ hatId: string; giverName: string; message: string; device: string; ipHash: string }> = {}) => {
  const device = o.device ?? 'd1';
  return createGift({ slug, hatId: o.hatId ?? (await presetHat(device)), giverName: 'Bo', message: '', ipHash: 'i', ...o, device });
};
const report = (giftId: string, device: string, ipHash: string) => reportGift({ giftId, device, ipHash });

describe('createGift', () => {
  test('a gift shows up on the page and is worn', async () => {
    const hatId = await presetHat('d1');
    const g = await createGift({ slug, hatId, giverName: ' 阿柴 ', message: '', device: 'd1', ipHash: 'i' });
    const page = (await getPublicPage(slug))!;
    const self = page.gifts[0]!;
    expect(self.self).toBe(true);
    expect(page.gifts.map((x) => x.id)).toEqual([self.id, g.id]);
    expect(page.worn).toEqual([self.id, g.id]);
    expect(page.giftCount).toBe(1);
    expect(g).toMatchObject({ giverName: '阿柴', self: false });
    expect(page.gifts[1]!.hat.id).toBe(hatId);
  });

  test('only the three newest are worn by default, newest last', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      ids.push((await give({ device: `d${i}` })).id);
      await new Promise((r) => setTimeout(r, 2));
    }
    const page = (await getPublicPage(slug))!;
    expect(page.gifts.filter((g) => !g.self).map((g) => g.id)).toEqual(ids);
    expect(page.worn).toEqual(ids.slice(1));
    expect(page.giftCount).toBe(4);
  });

  test('sending the same hat twice returns the same gift', async () => {
    const hatId = await presetHat('d1');
    const a = await give({ hatId });
    const b = await give({ hatId, giverName: 'Other', message: 'BLOCKME' });
    expect(b).toEqual(a);
    expect((await getPublicPage(slug))!.giftCount).toBe(1);
  });

  test('text is plain text, cleaned and capped', async () => {
    const g = await give({ giverName: '<img src=x onerror=1>🎄🎄🎄🎄🎄', message: 'a'.repeat(200) });
    expect(g.giverName).toBe('<img src=x o');
    expect([...g.message].length).toBe(20);
  });

  test('a message keeps its full-width punctuation', async () => {
    const g = await give({ message: '圣诞快乐，头别冻着！', giverName: '阿柴（小）' });
    expect(g.message).toBe('圣诞快乐，头别冻着！');
    expect(g.giverName).toBe('阿柴（小）');
    expect((await getPublicPage(slug))!.gifts[1]!.message).toBe('圣诞快乐，头别冻着！');
  });

  test('an empty (or invisible-only) name is stored empty: the page shows a default name in the viewer\'s language', async () => {
    const g = await give({ giverName: '\u{200B} ' });
    expect(g.giverName).toBe('');
    expect((await getPublicPage(slug))!.gifts[1]!.giverName).toBe('');
  });

  test('other device hat, blocked text, unknown page and hat', async () => {
    const hatId = await presetHat('d1');
    await expect(give({ hatId, device: 'intruder' })).rejects.toMatchObject({ code: 'forbidden', status: 403 });
    await expect(give({ hatId, message: 'BLOCKME' })).rejects.toMatchObject({ code: 'blocked', status: 422 });
    await expect(give({ hatId, giverName: 'BLOCKME' })).rejects.toMatchObject({ code: 'blocked' });
    await expect(give({ hatId: 'nope' })).rejects.toMatchObject({ code: 'not_found', status: 404 });
    await expect(give({ hatId: crypto.randomUUID() })).rejects.toMatchObject({ code: 'not_found' });
    await expect(createGift({ slug: 'nope234', hatId, giverName: 'Bo', message: '', device: 'd1', ipHash: 'i' })).rejects.toMatchObject({ code: 'not_found' });
    expect((await getPublicPage(slug))!.giftCount).toBe(0);
  });

  test('blocked hats are refused; pending and failed hats are giftable', async () => {
    const repo = getRepo();
    const spec = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'x', ipHash: 'i' })).hat.spec;
    const mk = (status: 'pending' | 'failed' | 'blocked', deviceId: string) =>
      repo.createHat({ kind: 'kit', source: 'word', sourceHash: 'w', deviceId, spec, imageKey: null, image: null, status, rarity: 'N' });
    await expect(give({ hatId: (await mk('blocked', 'd1')).id })).rejects.toMatchObject({ code: 'forbidden' });
    expect((await give({ hatId: (await mk('pending', 'd2')).id, device: 'd2' })).hat.status).toBe('pending');
    expect((await give({ hatId: (await mk('failed', 'd3')).id, device: 'd3' })).hat.status).toBe('failed');
  });

  test('a page with 100 gifts is full; a repeat of an existing gift still works', async () => {
    const repo = getRepo();
    const page = (await repo.getPageBySlug(slug))!;
    const spec = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'x', ipHash: 'i' })).hat.spec;
    let first = '';
    for (let i = 0; i < PAGE_MAX_GIFTS; i++) {
      const hat = await repo.createHat({ kind: 'kit', source: 'preset', sourceHash: 'p', deviceId: 'd1', spec, imageKey: null, image: null, status: 'ready', rarity: 'N' });
      if (i === 0) first = hat.id;
      await repo.createGift({ pageId: page.id, hatId: hat.id, giverName: 'Bo', message: '', deviceId: 'filler' + i, self: false });
    }
    await expect(give()).rejects.toMatchObject({ code: 'page_full', status: 409 });
    expect((await give({ hatId: first })).giverName).toBe('Bo');
  });

  test('the 100 cap counts visible gifts only: a hidden one frees a place', async () => {
    const repo = getRepo();
    const page = (await repo.getPageBySlug(slug))!;
    const spec = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'x', ipHash: 'i' })).hat.spec;
    let first = '';
    for (let i = 0; i < PAGE_MAX_GIFTS; i++) {
      const hat = await repo.createHat({ kind: 'kit', source: 'preset', sourceHash: 'p', deviceId: 'd1', spec, imageKey: null, image: null, status: 'ready', rarity: 'N' });
      const g = await repo.createGift({ pageId: page.id, hatId: hat.id, giverName: 'Bo', message: '', deviceId: 'filler' + i, self: false });
      if (i === 0) first = g.id;
    }
    await expect(give({ device: 'late' })).rejects.toMatchObject({ code: 'page_full' });
    await repo.setGiftStatus(first, 'hidden');
    expect((await give({ device: 'late' })).giverName).toBe('Bo');
    expect((await getPublicPage(slug))!.giftCount).toBe(PAGE_MAX_GIFTS);
  });

  test('one IP may give a page IP_GIFTS_PER_PAGE_PER_DAY gifts; another page or IP is not affected; logged', async () => {
    const repo = getRepo();
    const page = (await repo.getPageBySlug(slug))!;
    for (let i = 0; i < IP_GIFTS_PER_PAGE_PER_DAY; i++) await repo.addEvent({ kind: 'gift_try', deviceId: 'x' + i, ipHash: 'ip-busy-1', pageId: page.id });
    await expect(give({ ipHash: 'ip-busy-1' })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(warn).toHaveBeenCalledWith('rate limited', { rule: 'ip_gifts', ip: 'ip-bus' });
    expect(await repo.countEvents({ kind: 'gift_try', ipHash: 'ip-busy-1', sinceMs: 60_000 })).toBe(IP_GIFTS_PER_PAGE_PER_DAY);   // a refusal is not written
    expect((await give({ ipHash: 'ip-other' })).giverName).toBe('Bo');
    expect(await repo.countEvents({ kind: 'gift_try', ipHash: 'ip-other', pageId: page.id, sinceMs: 60_000 })).toBe(1);
    expect(await repo.countEvents({ kind: 'gift', ipHash: 'ip-other', pageId: page.id, sinceMs: 60_000 })).toBe(1);   // statistics
  });

  test('the per-IP gift cap holds under a burst: 60 parallel gifts from one IP create IP_GIFTS_PER_PAGE_PER_DAY', async () => {
    const hats = await Promise.all(Array.from({ length: 60 }, (_, n) => presetHat('burst' + n)));
    const got = await Promise.allSettled(hats.map((hatId, n) => give({ hatId, device: 'burst' + n, ipHash: 'one-ip' })));
    expect(got.filter((r) => r.status === 'fulfilled')).toHaveLength(IP_GIFTS_PER_PAGE_PER_DAY);
    expect((await getPublicPage(slug))!.giftCount).toBe(IP_GIFTS_PER_PAGE_PER_DAY);
  });

  test('order: the attempt is taken before moderation, so blocked text and moderation outages count against the cap', async () => {
    const repo = getRepo();
    const page = (await repo.getPageBySlug(slug))!;
    const hatId = await presetHat('d1');
    await expect(give({ hatId, message: 'BLOCKME', ipHash: 'spammer' })).rejects.toMatchObject({ code: 'blocked' });
    setAIForTests({ ...mockAI(), moderator: { check: async () => { throw new AppError('moderation_unavailable', 503); } } });
    await expect(give({ hatId, message: 'hi', ipHash: 'spammer' })).rejects.toMatchObject({ code: 'moderation_unavailable' });
    expect(await repo.countEvents({ kind: 'gift_try', ipHash: 'spammer', pageId: page.id, sinceMs: 60_000 })).toBe(2);
    // at the cap, moderation is not called at all
    for (let i = 2; i < IP_GIFTS_PER_PAGE_PER_DAY; i++) await repo.addEvent({ kind: 'gift_try', ipHash: 'spammer', pageId: page.id });
    const check = vi.fn(async () => ({ ok: true }));
    setAIForTests({ ...mockAI(), moderator: { check } });
    await expect(give({ hatId, message: 'hi', ipHash: 'spammer' })).rejects.toMatchObject({ code: 'rate_limited' });
    expect(check).not.toHaveBeenCalled();
  });

  test('a hat left pending by a killed job is given, and shown, as the tier-N kit hat', async () => {
    const pendingHat = async (device: string, w: string) => (await makeHat({ slug, source: { type: 'word', word: w }, device, ipHash: 'i' }, { schedule: () => {} })).hat;
    const early = await pendingHat('d1', '暴富');                             // given while its job still ran
    const g1 = await createGift({ slug, hatId: early.id, giverName: 'Bo', message: '', device: 'd1', ipHash: 'i' });
    expect(g1.hat.status).toBe('pending');
    const late = await pendingHat('d2', '上岸');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + JOB_STALE_MS + 1);
      const g2 = await createGift({ slug, hatId: late.id, giverName: 'Al', message: '', device: 'd2', ipHash: 'i' });
      expect(g2.hat).toMatchObject({ status: 'failed', rarity: 'N' });
      const page = (await getPublicPage(slug))!;
      for (const id of [g1.id, g2.id]) expect(page.gifts.find((g) => g.id === id)!.hat).toMatchObject({ status: 'failed', rarity: 'N' });
      expect(page.score).toBe(2);                                              // two tier-N hats, nothing rolled
      expect((await getRepo().getHat(early.id))!).toMatchObject({ status: 'failed', rarity: 'N' });
    } finally {
      vi.useRealTimers();
    }
  });

  test('the owner deletes the page while a gift is in moderation: the gift is refused and no row of it is left', async () => {
    const repo = getRepo();
    const page = (await repo.getPageBySlug(slug))!;
    const hatId = await presetHat('d1');
    setAIForTests({ ...mockAI(), moderator: { check: async () => { await deletePage(slug, ownerToken); return { ok: true }; } } });
    await expect(give({ hatId, message: '圣诞快乐' })).rejects.toMatchObject({ code: 'page_full' });
    expect(await repo.findGift(page.id, hatId)).toBeNull();
    expect(await repo.deletePageGifts(page.id)).toBe(0);                     // nothing at all left on the page
  });

  test('order: a repeat of an existing gift and a bad request take no attempt', async () => {
    const repo = getRepo();
    const hatId = await presetHat('d1');
    const a = await give({ hatId, ipHash: 'k' });
    expect((await give({ hatId, ipHash: 'k' })).id).toBe(a.id);
    await expect(give({ hatId: 'nope', ipHash: 'k' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(give({ hatId, device: 'intruder', ipHash: 'k' })).rejects.toMatchObject({ code: 'forbidden' });
    expect(await repo.countEvents({ kind: 'gift_try', ipHash: 'k', sinceMs: 60_000 })).toBe(1);
  });

  test('the 100 cap holds under a burst from many addresses', async () => {
    const repo = getRepo();
    const page = (await repo.getPageBySlug(slug))!;
    const spec = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'x', ipHash: 'i' })).hat.spec;
    for (let i = 0; i < PAGE_MAX_GIFTS - 2; i++) {
      const hat = await repo.createHat({ kind: 'kit', source: 'preset', sourceHash: 'p', deviceId: 'd1', spec, imageKey: null, image: null, status: 'ready', rarity: 'N' });
      await repo.createGift({ pageId: page.id, hatId: hat.id, giverName: 'Bo', message: '', deviceId: 'd1', self: false });
    }
    const hats = await Promise.all(Array.from({ length: 10 }, (_, n) => presetHat('late' + n)));
    const got = await Promise.allSettled(hats.map((hatId, n) => give({ hatId, device: 'late' + n, ipHash: 'ip' + n })));
    expect(got.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(got.every((r) => r.status === 'fulfilled' || (r.reason as { code: string }).code === 'page_full')).toBe(true);
    expect(await repo.countVisibleGifts(page.id)).toBe(PAGE_MAX_GIFTS);
  });

  test('a deleted page is not found', async () => {
    const hatId = await presetHat('d1');
    await deletePage(slug, ownerToken);
    await expect(give({ hatId })).rejects.toMatchObject({ code: 'not_found', status: 404 });
  });

  test('a lost race on the same hat returns the winner', async () => {
    const hatId = await presetHat('d1');
    const repo = getRepo();
    const real = repo.findGift.bind(repo);
    let calls = 0;
    const winner = await (async () => {
      const page = (await repo.getPageBySlug(slug))!;
      return repo.createGift({ pageId: page.id, hatId, giverName: 'Winner', message: '', deviceId: 'd1', self: false });
    })();
    vi.spyOn(repo, 'findGift').mockImplementation(async (p, h) => (calls++ === 0 ? null : real(p, h)));
    vi.spyOn(repo, 'findGiftByDevice').mockResolvedValueOnce(null);   // the winner was not there yet when this request looked
    expect((await give({ hatId })).id).toBe(winner.id);
  });

  test('an event failure does not fail the gift and is logged', async () => {
    const hatId = await presetHat('d1');
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(getRepo(), 'addEvent').mockRejectedValue(new Error('events down'));
    expect((await give({ hatId })).giverName).toBe('Bo');
    expect(err).toHaveBeenCalledOnce();
    expect(err).toHaveBeenCalledWith('gift event failed', { error: 'Error' });
  });

  test('a moderation outage fails closed for written text', async () => {
    const hatId = await presetHat('d1');
    setAIForTests({ ...mockAI(), moderator: { check: async () => { throw new AppError('moderation_unavailable', 503); } } });
    await expect(give({ hatId })).rejects.toMatchObject({ code: 'moderation_unavailable' });
    await expect(give({ hatId, giverName: '', message: 'hi' })).rejects.toMatchObject({ code: 'moderation_unavailable' });
    expect((await getPublicPage(slug))!.giftCount).toBe(0);
  });

  test('a gift with nothing written skips moderation, so it survives a moderation outage', async () => {
    const hatId = await presetHat('d1');
    const check = vi.fn(async () => { throw new AppError('moderation_unavailable', 503); });
    setAIForTests({ ...mockAI(), moderator: { check } });
    const g = await give({ hatId, giverName: ' ', message: '\u{200B}' });
    expect(g).toMatchObject({ giverName: '', message: '' });
    expect(check).not.toHaveBeenCalled();
  });
});

describe('a new gift is always worn', () => {
  const pageRow = async () => (await getRepo().getPageBySlug(slug))!;
  const wornNow = async () => (await getPublicPage(slug))!.worn;

  test('on top of the owner\'s chosen list', async () => {
    const a = await give({ device: 'd1' });
    await getRepo().setWorn((await pageRow()).id, [a.id]);
    const n = await give({ device: 'd2' });
    expect(await wornNow()).toEqual([a.id, n.id]);
    expect((await pageRow()).worn).toEqual([a.id, n.id]);
  });
  test('a chosen list of three: the bottom one leaves', async () => {
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await give({ device: `d${i}` })).id);
    const self = (await getPublicPage(slug))!.gifts[0]!.id;
    await getRepo().setWorn((await pageRow()).id, [self, ids[0]!, ids[1]!]);     // the owner's own hat may be chosen too
    const n = await give({ device: 'd9' });
    expect(await wornNow()).toEqual([ids[0], ids[1], n.id]);
  });
  test('an empty chosen list: the new gift alone', async () => {
    await give({ device: 'd1' });
    await getRepo().setWorn((await pageRow()).id, []);
    const n = await give({ device: 'd2' });
    expect(await wornNow()).toEqual([n.id]);
  });
  test('no chosen list stays the default (the newest three)', async () => {
    await give({ device: 'd1' });
    await give({ device: 'd2' });
    expect((await pageRow()).worn).toBeNull();
  });
  test('two parallel sends both land on the chosen list before any read repair', async () => {
    const first = await give();
    const repo = getRepo();
    const id = (await pageRow()).id;
    await repo.setWorn(id, [first.id]);
    const [a, b] = await Promise.all(['a', 'b'].map((device) => give({ device })));
    const page = await pageRow();
    expect(page.worn).toHaveLength(3);
    expect(page.worn![0]).toBe(first.id);
    expect(new Set(page.worn)).toEqual(new Set([first.id, a!.id, b!.id]));
    expect(page.score).toBe(3);
    await Promise.all([removeGift({ slug, ownerToken, giftId: a!.id }), give({ device: 'c' })]);
    const after = await pageRow();
    expect(after.worn).not.toContain(a!.id);
    expect(after.worn).toContain(b!.id);
    expect(after.score).toBe(3);
  });
});

describe('one gift each', () => {
  test('a device gives one hat per page: a second hat is already_gave (409) and takes no attempt; a repeat of the first still answers', async () => {
    const repo = getRepo();
    const first = await give({ ipHash: 'k' });
    const second = await presetHat('d1').catch(() => null);
    expect(second).toBeNull();   // making is refused too (see hats.test.ts); build the hat directly
    const spec = first.hat.spec;
    const other = await repo.createHat({ kind: 'kit', source: 'preset', sourceHash: 'preset:classic', deviceId: 'd1', spec, imageKey: null, image: null, status: 'ready', rarity: 'N' });
    await expect(give({ hatId: other.id, ipHash: 'k' })).rejects.toMatchObject({ code: 'already_gave', status: 409 });
    expect(await repo.countEvents({ kind: 'gift_try', ipHash: 'k', sinceMs: 60_000 })).toBe(1);
    expect((await give({ hatId: first.hat.id, ipHash: 'k' })).id).toBe(first.id);
    // another page is unaffected
    const leo = await createPage({ name: 'Leo', avatar: jpeg, device: 'owner2', locale: 'en' });
    expect((await createGift({ slug: leo.page.slug, hatId: other.id, giverName: '', message: '', device: 'd1', ipHash: 'k' })).hat.id).toBe(other.id);
  });

  test('the rule holds in the insert itself: with the early read missing the first gift, a second hat is still refused', async () => {
    const repo = getRepo();
    const first = await give();
    const other = await repo.createHat({ kind: 'kit', source: 'preset', sourceHash: 'preset:classic', deviceId: 'd1', spec: first.hat.spec, imageKey: null, image: null, status: 'ready', rarity: 'N' });
    vi.spyOn(repo, 'findGiftByDevice').mockResolvedValue(null);
    await expect(give({ hatId: other.id })).rejects.toMatchObject({ code: 'already_gave', status: 409 });
    expect((await getPublicPage(slug))!.giftCount).toBe(1);
  });

  test('the same hat sent twice at once: one gift, the other request gets it back as a repeat', async () => {
    const hatId = await presetHat('d1');
    const [a, b] = await Promise.all([give({ hatId }), give({ hatId })]);
    expect(a.id).toBe(b.id);
    expect((await getPublicPage(slug))!.giftCount).toBe(1);
  });

  test('a gift the owner took off frees the device to give again', async () => {
    const g = await give();
    await removeGift({ slug, giftId: g.id, ownerToken });
    expect((await give()).id).not.toBe(g.id);
  });

  test('two different hats sent at once by one device: exactly one stays on the page', async () => {
    const repo = getRepo();
    const spec = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'x', ipHash: 'i' })).hat.spec;
    const hats = await Promise.all(Array.from({ length: 5 }, () => repo.createHat({ kind: 'kit', source: 'preset', sourceHash: 'preset:classic', deviceId: 'racer', spec, imageKey: null, image: null, status: 'ready', rarity: 'N' })));
    const got = await Promise.allSettled(hats.map((h) => give({ hatId: h.id, device: 'racer' })));
    expect(got.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(got.every((r) => r.status === 'fulfilled' || (r.reason as { code: string }).code === 'already_gave')).toBe(true);
    const page = (await getPublicPage(slug))!;
    expect(page.giftCount).toBe(1);
    expect(page.gifts.filter((g) => !g.self)).toHaveLength(1);
  });

  test('the owner cannot give to their own page; the operator may give more than once', async () => {
    const ownHat = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'owner', ipHash: 'i', admin: true })).hat.id;
    await expect(createGift({ slug, hatId: ownHat, giverName: '', message: '', device: 'owner', ipHash: 'i' })).rejects.toMatchObject({ code: 'forbidden', status: 403 });
    // the owner's own self hat cannot be re-sent either
    const selfHat = (await getPublicPage(slug))!.gifts[0]!.hat.id;
    await expect(createGift({ slug, hatId: selfHat, giverName: '', message: '', device: 'owner', ipHash: 'i' })).rejects.toMatchObject({ code: 'forbidden' });
    const a = await createGift({ slug, hatId: ownHat, giverName: '', message: '', device: 'owner', ipHash: 'i', admin: true });
    const b = await createGift({ slug, hatId: await presetHat('d9'), giverName: '', message: '', device: 'd9', ipHash: 'i' });
    const extra = (await makeHat({ slug, source: { type: 'preset', id: 'gold' }, device: 'd9', ipHash: 'i', admin: true })).hat.id;
    const c = await createGift({ slug, hatId: extra, giverName: '', message: '', device: 'd9', ipHash: 'i', admin: true });
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
    expect((await getPublicPage(slug))!.giftCount).toBe(3);
  });
});

describe('page score', () => {
  test('follows gifts: recomputed after a gift and after the owner takes one off; the self gift never counts', async () => {
    const repo = getRepo();
    const page = (await repo.getPageBySlug(slug))!;
    expect(page.score).toBe(0);
    const spec = (await makeHat({ slug, source: { type: 'preset', id: 'classic' }, device: 'x', ipHash: 'i' })).hat.spec;
    const sr = await repo.createHat({ kind: 'ai', source: 'word', sourceHash: 'copy:word:x', deviceId: 'a', spec, imageKey: null, image: null, status: 'ready', rarity: 'SR' });
    const g1 = await give({ hatId: sr.id, device: 'a' });
    expect((await repo.getPageBySlug(slug))!.score).toBe(10);
    await give({ device: 'b' });
    expect((await getPublicPage(slug))!.score).toBe(11);
    await removeGift({ slug, giftId: g1.id, ownerToken });
    expect((await getPublicPage(slug))!.score).toBe(1);
  });

  test('gift creation and removal never send a second, possibly stale score or worn write', async () => {
    const repo = getRepo();
    const setScore = vi.spyOn(repo, 'setPageScore');
    const setWorn = vi.spyOn(repo, 'setWorn');
    const g = await give();
    await removeGift({ slug, ownerToken, giftId: g.id });
    expect(setScore).not.toHaveBeenCalled();
    expect(setWorn).not.toHaveBeenCalled();
    expect((await repo.getPageBySlug(slug))!.score).toBe(0);
  });
});

describe('reportGift', () => {
  test('a report never hides the gift: it is recorded and logged (distinct devices and networks, no text)', async () => {
    const g = await give({ message: 'secret note' });
    const pageId = (await getRepo().getPageBySlug(slug))!.id;
    expect(await report(g.id, 'a', 'ip-a')).toEqual({ hidden: false });
    expect(await report(g.id, 'a', 'ip-b')).toEqual({ hidden: false });
    expect(await report(g.id, 'b', 'ip-b')).toEqual({ hidden: false });
    expect(await report(g.id, 'c', 'ip-c')).toEqual({ hidden: false });
    const page = (await getPublicPage(slug))!;
    expect(page.gifts.filter((x) => !x.self).map((x) => x.id)).toEqual([g.id]);
    expect(page.giftCount).toBe(1);
    expect((await getRepo().getGift(g.id))!.status).toBe('visible');
    expect(warn).toHaveBeenCalledTimes(4);
    expect(warn).toHaveBeenNthCalledWith(1, 'gift reported', { gift: g.id, page: pageId, devices: 1, ips: 1 });
    expect(warn).toHaveBeenLastCalledWith('gift reported', { gift: g.id, page: pageId, devices: 3, ips: 3 });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/secret|Bo/);
  });

  test('a gift the owner took off still answers hidden: false (nothing about it is revealed)', async () => {
    const g = await give();
    await removeGift({ slug, giftId: g.id, ownerToken });
    expect(await report(g.id, 'a', 'ip-a')).toEqual({ hidden: false });
  });

  test('one IP may send IP_REPORTS_PER_HOUR reports an hour; every attempt counts, unknown gifts too; logged', async () => {
    const g = await give();
    for (let i = 0; i < IP_REPORTS_PER_HOUR - 1; i++) await expect(report(crypto.randomUUID(), 'd' + i, 'noisy-ip')).rejects.toMatchObject({ code: 'not_found' });
    expect((await report(g.id, 'x', 'noisy-ip')).hidden).toBe(false);
    await expect(report(g.id, 'y', 'noisy-ip')).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(warn).toHaveBeenCalledWith('rate limited', { rule: 'ip_reports', ip: 'noisy-' });
    expect(await getRepo().countEvents({ kind: 'report', ipHash: 'noisy-ip', sinceMs: 60_000 })).toBe(IP_REPORTS_PER_HOUR);
    expect((await report(g.id, 'y', 'quiet-ip')).hidden).toBe(false);
  });

  test('the report cap holds under a burst: 50 parallel reports from one IP, IP_REPORTS_PER_HOUR pass', async () => {
    const g = await give();
    const got = await Promise.allSettled(Array.from({ length: 50 }, (_, n) => report(g.id, 'r' + n, 'burst-ip')));
    expect(got.filter((r) => r.status === 'fulfilled')).toHaveLength(IP_REPORTS_PER_HOUR);
  });

  test('unknown or malformed gift ids are not found', async () => {
    await expect(report('nope', 'a', 'i')).rejects.toMatchObject({ code: 'not_found', status: 404 });
    await expect(report(crypto.randomUUID(), 'a', 'i')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('removeGift (the owner takes a hat off)', () => {
  test('hides the gift at once with the owner token', async () => {
    const g = await give();
    await removeGift({ slug, giftId: g.id, ownerToken });
    const page = (await getPublicPage(slug))!;
    expect(page.gifts.map((x) => x.self)).toEqual([true]);
    expect(page.giftCount).toBe(0);
    expect((await getRepo().getGift(g.id))!.status).toBe('hidden');
    await expect(removeGift({ slug, giftId: g.id, ownerToken })).resolves.toBeUndefined();   // again: still fine
  });

  test('a wrong token is forbidden (before the gift is looked up); unknown gifts and other pages\' gifts are not found', async () => {
    const g = await give();
    await expect(removeGift({ slug, giftId: g.id, ownerToken: 'wrong' })).rejects.toMatchObject({ code: 'forbidden', status: 403 });
    await expect(removeGift({ slug, giftId: crypto.randomUUID(), ownerToken: 'wrong' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(removeGift({ slug, giftId: crypto.randomUUID(), ownerToken })).rejects.toMatchObject({ code: 'not_found', status: 404 });
    await expect(removeGift({ slug, giftId: 'nope', ownerToken })).rejects.toMatchObject({ code: 'not_found' });
    const other = await createPage({ name: 'Leo', avatar: jpeg, device: 'owner2', locale: 'en' });
    await expect(removeGift({ slug: other.page.slug, giftId: g.id, ownerToken: other.ownerToken })).rejects.toMatchObject({ code: 'not_found' });
    await expect(removeGift({ slug: 'nope234', giftId: g.id, ownerToken })).rejects.toMatchObject({ code: 'not_found' });
    expect((await getPublicPage(slug))!.gifts.filter((x) => !x.self).map((x) => x.id)).toEqual([g.id]);
  });
});

describe('getPublicPage with gifts', () => {
  test('reads hats in one query and skips a gift whose hat is missing', async () => {
    const repo = getRepo();
    const a = await give({ device: 'd1' });
    await new Promise((r) => setTimeout(r, 2));
    const b = await give({ device: 'd2' });
    const getHat = vi.spyOn(repo, 'getHat');
    const byIds = vi.spyOn(repo, 'getHatsByIds');
    const selfId = (await getPublicPage(slug))!.gifts[0]!.id;
    byIds.mockClear();
    expect((await getPublicPage(slug))!.gifts.map((g) => g.id)).toEqual([selfId, a.id, b.id]);
    expect(byIds).toHaveBeenCalledOnce();
    expect(getHat).not.toHaveBeenCalled();
    byIds.mockImplementation(async (ids) => (await Promise.all(ids.map((i) => repo.getHat(i)))).filter((h) => h && h.id !== a.hat.id) as never);
    expect((await getPublicPage(slug))!.gifts.map((g) => g.id)).toEqual([selfId, b.id]);
  });
});
