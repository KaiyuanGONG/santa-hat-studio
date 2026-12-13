import { beforeEach, describe, expect, test } from 'vitest';
import type { Rarity } from '@/shared/rarity';
import type { Analysis, Anchor, HatSpec, Palette } from '@/shared/types';
import { makeMemoryRepo } from './memory';
import { makeSupabaseRepo } from './supabase';
import { AlreadyGaveError, DuplicateError, PageFullError, type GiftRow, type HatRow, type PageRow, type Repo } from './types';

const analysis = { v: 1, subject: 'person', hasHead: true, eyeLineY: 0.4, headLeftX: 0.3, headRightX: 0.7, tiltDeg: 0, traits: '', flagged: false, flagReason: '' } satisfies Analysis;
const palette = { bg: '#000', bgDeep: '#000', bgLift: '#000', soft: '#000', ink: '#000', cream: '#fff', accent: '#f00', accentDeep: '#a00', hue: 0, hue2: 0, xmas: '#f00', xmasInk: '#fff' } satisfies Palette;
const anchor = { x: 0.5, y: 0.3, w: 0.4, tilt: 0, corner: false } satisfies Anchor;
const spec = { id: 's', name: 'Hat', from: 'test', shape: 'beanie', body: '#f00', brim: '#fff', pattern: 'plain', topper: 'pom', seed: 1 } satisfies HatSpec;

const pageFixture = (o: Partial<PageRow> = {}) => ({ slug: 'slug2345', ownerTokenHash: 'th', deviceId: 'd0', name: 'Ada', avatarKey: 'a.png', analysis, palette, anchor, locale: 'en', ref: null as string | null, ...o });
const hatFixture = (o: Partial<HatRow> = {}) => ({ kind: 'ai' as const, source: 'avatar' as const, sourceHash: 'hash', deviceId: 'd0', spec, imageKey: null, image: null, status: 'pending' as const, rarity: 'N' as Rarity, ...o });
const giftFixture = (o: Partial<GiftRow> = {}) => ({ pageId: 'p1', hatId: 'h1', giverName: 'Bo', message: 'hi', deviceId: 'd0', self: false, ...o });

// Every test draws fresh identifiers so it never depends on rows left in a shared database.
const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
const rand = (n: number) => Array.from({ length: n }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
const newSlug = () => rand(7);

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_KEY;

// Foreign keys need real parents in Supabase; memory accepts any ids.
type Parents = (repo: Repo) => Promise<{ pageId: string; hatId: string }>;
const memoryParents: Parents = async () => ({ pageId: 'p1', hatId: 'h1' });
const supabaseParents: Parents = async (repo) => ({
  pageId: (await repo.createPage(pageFixture({ slug: newSlug() }))).id,
  hatId: (await repo.createHat(hatFixture())).id,
});

const impls: [string, () => Repo, Parents][] = [['memory', makeMemoryRepo, memoryParents]];
if (url && key) {
  impls.push(['supabase', () => {
    process.env.REPO = 'supabase';
    process.env.SUPABASE_URL = url;
    process.env.SUPABASE_SERVICE_ROLE_KEY = key;
    return makeSupabaseRepo();
  }, supabaseParents]);
}

describe.each(impls)('repo contract: %s', (_name, make, parents) => {
  let repo: Repo;
  beforeEach(() => { repo = make(); });

  test('page round trip and soft delete', async () => {
    const slug = newSlug();
    const p = await repo.createPage(pageFixture({ slug }));
    expect((await repo.getPageBySlug(slug))!.id).toBe(p.id);
    expect(await repo.erasePage(p.id, analysis)).not.toBeNull(); expect(await repo.getPageBySlug(slug)).toBeNull();
  });
  test('a completed hat keeps both translations with its public design on a cache hit', async () => {
    const sourceHash = 'word:' + newSlug();
    const hat = await repo.createHat(hatFixture({ source: 'word', sourceHash }));
    const card = { 'zh-CN': ['晚安', '半夜的赞还在。', '枕头 75% · 手机 24% · 赞 1%'],
      en: ['Bedtime', 'You liked my post at 2 a.m.', 'pillow 75% · phone 24% · like 1%'] } as const;
    await repo.updateHat(hat.id, { status: 'ready', spec: { ...hat.spec, card } });
    expect((await repo.findReadyHats(sourceHash, undefined, 1))[0]?.spec.card).toEqual(card);
  });
  test('portrait choices are atomic and hidden pins stay cleared even after unhide', async () => {
    const p = await repo.createPage(pageFixture({ slug: newSlug() }));
    const hat = await repo.createHat(hatFixture());
    const gift = await repo.createGift(giftFixture({ pageId: p.id, hatId: hat.id }));
    const read = async () => (await repo.getPageBySlug(p.slug))!.display;
    const chosen = { main: gift.id, featured: [gift.id], fit: null };
    const none = { main: null, featured: [], fit: null };
    expect(await read()).toBeNull();
    expect(await repo.setDisplay(p.id, chosen, null)).toBe(true);
    expect(await repo.setDisplay(p.id, none, null)).toBe(false);
    expect(await read()).toEqual(chosen);
    await repo.setGiftStatus(gift.id, 'hidden');
    expect(await read()).toBeNull();
    expect(await repo.setDisplay(p.id, chosen, null)).toBe(false);
    await repo.setGiftStatus(gift.id, 'visible');
    expect(await read()).toBeNull();
    expect(await repo.setDisplay(p.id, chosen, null)).toBe(true);
    await repo.deletePageGifts(p.id);
    expect(await read()).toBeNull();
    expect(await repo.setDisplay(p.id, none, null)).toBe(true);
    expect((await repo.erasePage(p.id, analysis))!.display).toBeNull();
    expect(await repo.setDisplay(p.id, none, null)).toBe(false);
  });
  test('erasing a page: marked deleted, owner fields blank; a second erase is a no-op', async () => {
    const blank = { ...analysis, subject: 'other', hasHead: false, traits: '' } satisfies Analysis;
    const ref = newSlug();
    const p = await repo.createPage(pageFixture({ slug: newSlug(), ref }));
    await repo.setPageScore(p.id, 7);
    await repo.setWorn(p.id, []);
    const row = await repo.erasePage(p.id, blank);
    expect(row).toMatchObject({ id: p.id, slug: p.slug, name: '', analysis: blank, worn: null, score: 0, ref: null, avatarKey: p.avatarKey });
    expect(row!.deletedAt).not.toBeNull();
    expect(await repo.getPageBySlug(p.slug)).toBeNull();
    expect(await repo.erasePage(p.id, blank)).toBeNull();
    expect(await repo.erasePage(crypto.randomUUID(), blank)).toBeNull();
  });
  test('deleting a page\'s gifts: every status and the self gift go, reports with them; hats and other pages stay', async () => {
    const page = (await repo.createPage(pageFixture({ slug: newSlug() }))).id;
    const other = (await repo.createPage(pageFixture({ slug: newSlug() }))).id;
    const [h1, h2, h3, h4] = await Promise.all([0, 1, 2, 3].map(() => repo.createHat(hatFixture())));
    const own = await repo.createGift(giftFixture({ pageId: page, hatId: h1!.id, self: true }));
    const friend = await repo.createGift(giftFixture({ pageId: page, hatId: h2!.id, deviceId: 'f1', giverName: 'Bo', message: 'hi' }));
    const hidden = await repo.createGift(giftFixture({ pageId: page, hatId: h3!.id, deviceId: 'f2' }));
    await repo.setGiftStatus(hidden.id, 'hidden');
    const elsewhere = await repo.createGift(giftFixture({ pageId: other, hatId: h4!.id }));
    await repo.addReport(friend.id, 'v1', 'ip1');
    expect(await repo.deletePageGifts(page)).toBe(3);
    for (const g of [own, friend, hidden]) expect(await repo.getGift(g.id)).toBeNull();
    expect(await repo.listGifts(page)).toEqual([]);
    expect((await repo.getGift(elsewhere.id))!.id).toBe(elsewhere.id);
    for (const h of [h1, h2, h3, h4]) expect((await repo.getHat(h!.id))!.id).toBe(h!.id);
    expect(await repo.deletePageGifts(page)).toBe(0);
  });
  test('a deleted page takes no gift: refused like a full page and nothing inserted; its avatar is no longer live', async () => {
    const avatarKey = `a/${rand(16)}.webp`;
    const p = await repo.createPage(pageFixture({ slug: newSlug(), avatarKey }));
    const hat = await repo.createHat(hatFixture());
    expect(await repo.isLiveAvatar(avatarKey)).toBe(true);
    expect(await repo.isLiveAvatar(`a/${rand(16)}.webp`)).toBe(false);
    await repo.erasePage(p.id, analysis);
    expect(await repo.isLiveAvatar(avatarKey)).toBe(false);
    await expect(repo.createGift(giftFixture({ pageId: p.id, hatId: hat.id, deviceId: `d-${rand(8)}` }))).rejects.toBeInstanceOf(PageFullError);
    await expect(repo.createGift(giftFixture({ pageId: p.id, hatId: hat.id, deviceId: `d-${rand(8)}` }), 100, true)).rejects.toBeInstanceOf(PageFullError);
    await expect(repo.createGift(giftFixture({ pageId: p.id, hatId: hat.id, self: true }))).rejects.toBeInstanceOf(PageFullError);
    expect(await repo.findGift(p.id, hat.id)).toBeNull();
    expect(await repo.listGifts(p.id)).toEqual([]);
    expect(await repo.countVisibleGifts(p.id)).toBe(0);
    expect(await repo.deletePageGifts(p.id)).toBe(0);                       // not even a hidden row
  });
  test('slug is unique', async () => { const slug = newSlug(); await repo.createPage(pageFixture({ slug })); await expect(repo.createPage(pageFixture({ slug }))).rejects.toThrow(); await expect(repo.createPage(pageFixture({ slug }))).rejects.toBeInstanceOf(DuplicateError); });
  test('ready hats are found by hash and optionally by device', async () => {
    const h1 = `h-${rand(8)}`, d1 = `d-${rand(8)}`, d2 = `d-${rand(8)}`;
    const a = await repo.createHat(hatFixture({ sourceHash: h1, deviceId: d1, kind: 'ai', status: 'ready' }));
    await repo.createHat(hatFixture({ sourceHash: h1, deviceId: d2, kind: 'ai', status: 'pending' }));
    expect((await repo.findReadyHats(h1)).map(h => h.id)).toEqual([a.id]); expect(await repo.findReadyHats(h1, d2)).toEqual([]);
  });
  test('gifts: one per (page, hat); listing and counting skip hidden', async () => {
    const { pageId, hatId } = await parents(repo);
    const g = await repo.createGift(giftFixture({ pageId, hatId }));
    await expect(repo.createGift(giftFixture({ pageId, hatId }))).rejects.toThrow();
    await expect(repo.createGift(giftFixture({ pageId, hatId }))).rejects.toBeInstanceOf(DuplicateError);
    expect(await repo.countVisibleGifts(pageId)).toBe(1);
    await repo.setGiftStatus(g.id, 'hidden'); expect(await repo.listGifts(pageId)).toEqual([]); expect(await repo.countVisibleGifts(pageId)).toBe(0);
  });
  test('reports count distinct devices and distinct IP hashes; a device counts once, with its first IP', async () => {
    const { pageId, hatId } = await parents(repo);
    const g = await repo.createGift(giftFixture({ pageId, hatId }));
    const [r1, r2, r3, ip1, ip2] = [`d-${rand(8)}`, `d-${rand(8)}`, `d-${rand(8)}`, `i-${rand(8)}`, `i-${rand(8)}`];
    expect(await repo.addReport(g.id, r1, ip1)).toEqual({ devices: 1, ips: 1 });
    expect(await repo.addReport(g.id, r1, ip2)).toEqual({ devices: 1, ips: 1 });
    expect(await repo.addReport(g.id, r2, ip1)).toEqual({ devices: 2, ips: 1 });
    expect(await repo.addReport(g.id, r3, ip2)).toEqual({ devices: 3, ips: 2 });
  });
  test('reports without an IP hash count as one bucket', async () => {
    const { pageId, hatId } = await parents(repo);
    const g = await repo.createGift(giftFixture({ pageId, hatId }));
    expect(await repo.addReport(g.id, `d-${rand(8)}`, null)).toEqual({ devices: 1, ips: 1 });
    expect(await repo.addReport(g.id, `d-${rand(8)}`, null)).toEqual({ devices: 2, ips: 1 });
    expect(await repo.addReport(g.id, `d-${rand(8)}`, `i-${rand(8)}`)).toEqual({ devices: 3, ips: 2 });
  });
  test('getGift finds a gift of any status; unknown id is null', async () => {
    const { pageId, hatId } = await parents(repo);
    const g = await repo.createGift(giftFixture({ pageId, hatId }));
    expect(await repo.getGift(g.id)).toEqual(g);
    await repo.setGiftStatus(g.id, 'hidden');
    expect((await repo.getGift(g.id))!.status).toBe('hidden');
    expect(await repo.getGift(crypto.randomUUID())).toBeNull();
  });
  test('getHatsByIds returns the existing hats in any order; empty input is empty', async () => {
    const a = await repo.createHat(hatFixture({ sourceHash: `h-${rand(8)}` }));
    const b = await repo.createHat(hatFixture({ sourceHash: `h-${rand(8)}` }));
    const got = await repo.getHatsByIds([a.id, b.id, crypto.randomUUID()]);
    expect(got.map((h) => h.id).sort()).toEqual([a.id, b.id].sort());
    expect(await repo.getHatsByIds([])).toEqual([]);
  });
  test('events count inside a window and cost sums', async () => {
    const [d1, d2, i1, p1] = [`d-${rand(8)}`, `d-${rand(8)}`, `i-${rand(8)}`, `p-${rand(8)}`];
    const before = await repo.sumCost(60_000);
    await repo.addEvent({ kind: 'try', deviceId: d1, pageId: p1 }); await repo.addEvent({ kind: 'gen', ipHash: i1, costUsd: 0.042 });
    expect(await repo.countEvents({ kind: 'try', deviceId: d1, pageId: p1, sinceMs: 60_000 })).toBe(1);
    expect(await repo.countEvents({ kind: 'try', deviceId: d2, sinceMs: 60_000 })).toBe(0); expect((await repo.sumCost(60_000)) - before).toBeCloseTo(0.042);
  });
  test('cost sums every kind, refunds included', async () => {
    const [d1, i1, p1] = [`d-${rand(8)}`, `i-${rand(8)}`, `p-${rand(8)}`];
    const before = await repo.sumCost(60_000);
    await repo.addEvent({ kind: 'analysis', deviceId: d1, ipHash: i1, costUsd: 0.001 });
    await repo.addEvent({ kind: 'gen', deviceId: d1, ipHash: i1, pageId: p1, costUsd: 0.025 });
    await repo.addEvent({ kind: 'gen_refund', deviceId: d1, ipHash: i1, pageId: p1, costUsd: -0.025 });
    expect((await repo.sumCost(60_000)) - before).toBeCloseTo(0.001);
    expect(await repo.countEvents({ kind: 'gen', ipHash: i1, sinceMs: 60_000 })).toBe(1);
    expect(await repo.countEvents({ kind: 'gen', ipHash: i1, pageId: p1, deviceId: d1, sinceMs: 60_000 })).toBe(1);
  });

  test('admit: under every cap the event is written and null comes back', async () => {
    const [d1, i1, p1] = [`d-${rand(8)}`, `i-${rand(8)}`, `p-${rand(8)}`];
    const got = await repo.admit({
      checks: [{ name: 'ip', kind: 'try', ipHash: i1, sinceMs: 60_000, max: 2 }, { name: 'device', kind: 'try', deviceId: d1, pageId: p1, sinceMs: 60_000, max: 1 }],
      event: { kind: 'try', deviceId: d1, ipHash: i1, pageId: p1 },
    });
    expect(got).toBeNull();
    expect(await repo.countEvents({ kind: 'try', deviceId: d1, ipHash: i1, pageId: p1, sinceMs: 60_000 })).toBe(1);
  });
  test('admit: the first check at its max is named (checks in order) and nothing is written', async () => {
    const [d1, i1, p1] = [`d-${rand(8)}`, `i-${rand(8)}`, `p-${rand(8)}`];
    await repo.addEvent({ kind: 'try', deviceId: d1, ipHash: i1, pageId: p1 });
    const checks = [
      { name: 'other', kind: 'try', ipHash: `i-${rand(8)}`, sinceMs: 60_000, max: 1 },
      { name: 'device', kind: 'try', deviceId: d1, pageId: p1, sinceMs: 60_000, max: 1 },
      { name: 'ip', kind: 'try', ipHash: i1, sinceMs: 60_000, max: 1 },
    ];
    expect(await repo.admit({ checks, event: { kind: 'try', deviceId: d1, ipHash: i1, pageId: p1 } })).toBe('device');
    expect(await repo.admit({ checks: [checks[2]!, checks[1]!], event: { kind: 'try', deviceId: d1, ipHash: i1, pageId: p1 } })).toBe('ip');
    expect(await repo.countEvents({ kind: 'try', ipHash: i1, sinceMs: 60_000 })).toBe(1);
    // another kind, page or an empty window does not count
    expect(await repo.admit({ checks: [{ name: 'gen', kind: 'gen', ipHash: i1, sinceMs: 60_000, max: 1 }, { name: 'page', kind: 'try', deviceId: d1, pageId: `p-${rand(8)}`, sinceMs: 60_000, max: 1 }], event: { kind: 'x' } })).toBeNull();
  });
  test('admit: the budget refuses when the window spend plus this cost would pass maxUsd; costs are recorded', async () => {
    const [d1, i1] = [`d-${rand(8)}`, `i-${rand(8)}`];
    const before = await repo.sumCost(3_600_000);
    const budget = { sinceMs: 3_600_000, maxUsd: before + 0.05 };
    expect(await repo.admit({ checks: [], budget, event: { kind: 'gen', deviceId: d1, ipHash: i1, costUsd: 0.025 } })).toBeNull();
    expect(await repo.admit({ checks: [], budget, event: { kind: 'gen', deviceId: d1, ipHash: i1, costUsd: 0.026 } })).toBe('budget');
    expect(await repo.admit({ checks: [], budget, event: { kind: 'gen', deviceId: d1, ipHash: i1, costUsd: 0.025 } })).toBeNull();
    expect((await repo.sumCost(3_600_000)) - before).toBeCloseTo(0.05);
    expect(await repo.countEvents({ kind: 'gen', deviceId: d1, sinceMs: 60_000 })).toBe(2);
    // a check that fails is named before the budget
    expect(await repo.admit({ checks: [{ name: 'device', kind: 'gen', deviceId: d1, sinceMs: 60_000, max: 2 }], budget, event: { kind: 'gen', deviceId: d1, costUsd: 1 } })).toBe('device');
  });
  test('admit: 50 parallel calls against max 5 admit exactly 5', async () => {
    const [i1, p1] = [`i-${rand(8)}`, `p-${rand(8)}`];
    const check = { name: 'cap', kind: 'try', ipHash: i1, pageId: p1, sinceMs: 60_000, max: 5 };
    const got = await Promise.all(Array.from({ length: 50 }, (_, n) =>
      repo.admit({ checks: [check], event: { kind: 'try', deviceId: `d${n}`, ipHash: i1, pageId: p1 } })));
    expect(got.filter((r) => r === null)).toHaveLength(5);
    expect(got.filter((r) => r === 'cap')).toHaveLength(45);
    expect(await repo.countEvents({ kind: 'try', ipHash: i1, pageId: p1, sinceMs: 60_000 })).toBe(5);
  });
  test('admit: with $0.01 of budget left, 50 parallel $0.025 reservations admit none', async () => {
    const i1 = `i-${rand(8)}`;
    const before = await repo.sumCost(3_600_000);
    const budget = { sinceMs: 3_600_000, maxUsd: before + 0.01 };
    const got = await Promise.all(Array.from({ length: 50 }, (_, n) =>
      repo.admit({ checks: [], budget, event: { kind: 'gen', deviceId: `d${n}`, ipHash: i1, costUsd: 0.025 } })));
    expect(got.every((r) => r === 'budget')).toBe(true);
    expect(await repo.countEvents({ kind: 'gen', ipHash: i1, sinceMs: 60_000 })).toBe(0);
  });
  test('createGift with a page cap: a full page throws PageFullError; hidden gifts do not count', async () => {
    const { pageId, hatId } = await parents(repo);
    const second = (await repo.createHat(hatFixture())).id;
    const g = await repo.createGift(giftFixture({ pageId, hatId }), 1);
    await expect(repo.createGift(giftFixture({ pageId, hatId: second }), 1)).rejects.toBeInstanceOf(PageFullError);
    await repo.setGiftStatus(g.id, 'hidden');
    expect((await repo.createGift(giftFixture({ pageId, hatId: second }), 1)).hatId).toBe(second);
  });
  test('a hat round-trips its rarity and updateHat changes it', async () => {
    const h = await repo.createHat(hatFixture({ rarity: 'SSR' }));
    expect(h.rarity).toBe('SSR');
    expect((await repo.getHat(h.id))!.rarity).toBe('SSR');
    await repo.updateHat(h.id, { rarity: 'N' });
    expect((await repo.getHat(h.id))!.rarity).toBe('N');
  });
  test('a self gift is stored as such, is not counted, and does not use up the cap', async () => {
    const { pageId, hatId } = await parents(repo);
    const second = (await repo.createHat(hatFixture())).id;
    const mine = await repo.createGift(giftFixture({ pageId, hatId, self: true }), 1);
    expect(mine.self).toBe(true);
    expect(await repo.countVisibleGifts(pageId)).toBe(0);
    expect((await repo.listGifts(pageId)).map((g) => g.id)).toEqual([mine.id]);
    const friend = await repo.createGift(giftFixture({ pageId, hatId: second }), 1);
    expect(friend.self).toBe(false);
    expect(await repo.countVisibleGifts(pageId)).toBe(1);
    const third = (await repo.createHat(hatFixture())).id;
    await expect(repo.createGift(giftFixture({ pageId, hatId: third }), 1)).rejects.toBeInstanceOf(PageFullError);
  });
  test('findGiftByDevice returns the newest visible friend gift of that device and ignores hidden and self ones', async () => {
    const { pageId, hatId } = await parents(repo);
    const [dev, other] = [`d-${rand(8)}`, `d-${rand(8)}`];
    const hat = async () => (await repo.createHat(hatFixture())).id;
    expect(await repo.findGiftByDevice(pageId, dev)).toBeNull();
    await repo.createGift(giftFixture({ pageId, hatId, deviceId: dev, self: true }));
    expect(await repo.findGiftByDevice(pageId, dev)).toBeNull();
    const hidden = await repo.createGift(giftFixture({ pageId, hatId: await hat(), deviceId: dev }));
    await repo.setGiftStatus(hidden.id, 'hidden');
    expect(await repo.findGiftByDevice(pageId, dev)).toBeNull();
    const first = await repo.createGift(giftFixture({ pageId, hatId: await hat(), deviceId: dev }));
    expect((await repo.findGiftByDevice(pageId, dev))!.id).toBe(first.id);
    await new Promise((r) => setTimeout(r, 5));
    const newer = await repo.createGift(giftFixture({ pageId, hatId: await hat(), deviceId: dev }));
    expect((await repo.findGiftByDevice(pageId, dev))!.id).toBe(newer.id);
    expect(await repo.findGiftByDevice(pageId, other)).toBeNull();
  });
  test('setWorn round-trips and accepts null; setPageScore stores the score', async () => {
    const slug = newSlug();
    const p = await repo.createPage(pageFixture({ slug }));
    expect(p.worn).toBeNull(); expect(p.score).toBe(0); expect(p.ref).toBeNull();
    const ids = [];
    for (let i = 0; i < 2; i++) {
      const hat = await repo.createHat(hatFixture());
      ids.push((await repo.createGift(giftFixture({ pageId: p.id, hatId: hat.id }))).id);
    }
    expect(await repo.setWorn(p.id, ids)).toBe(true);
    expect((await repo.getPageBySlug(slug))!.worn).toEqual(ids);
    await repo.setWorn(p.id, []); expect((await repo.getPageBySlug(slug))!.worn).toEqual([]);
    await repo.setWorn(p.id, null); expect((await repo.getPageBySlug(slug))!.worn).toBeNull();
    await repo.setPageScore(p.id, 12); expect((await repo.getPageBySlug(slug))!.score).toBe(12);
  });
  test('selected hats are saved only if neither the choice nor the visible gifts changed', async () => {
    const p = await repo.createPage(pageFixture({ slug: newSlug() }));
    const give = async (rarity: Rarity, self = false) => {
      const hat = await repo.createHat(hatFixture({ rarity }));
      return repo.createGift(giftFixture({ pageId: p.id, hatId: hat.id, self }));
    };
    const own = await give('UR', true);
    const first = { worn: null, visible: [own.id] };
    const friend = await give('R');
    expect(await repo.setWorn(p.id, [], first)).toBe(false); // null stayed null but the default list changed
    const next = { worn: null, visible: [own.id, friend.id] };
    expect(await repo.setWorn(p.id, [own.id], next)).toBe(true);
    expect(await repo.setWorn(p.id, [], next)).toBe(false);
    expect(await repo.setWorn(p.id, [friend.id, friend.id])).toBe(false);
    expect(await repo.setWorn(p.id, [crypto.randomUUID()])).toBe(false);
    const latest = await give('SSR');
    expect(await repo.getPageBySlug(p.slug)).toMatchObject({ worn: [own.id, latest.id], score: 43 });
    await repo.updateHat(latest.hatId, { status: 'failed', rarity: 'N' });
    expect(await repo.getPageBySlug(p.slug)).toMatchObject({ score: 4 });
    await repo.setGiftStatus(latest.id, 'hidden');
    expect(await repo.setWorn(p.id, [latest.id])).toBe(false);
    await repo.setPageScore(p.id, 100);
    await repo.refreshPageScore(p.id);
    expect(await repo.getPageBySlug(p.slug)).toMatchObject({ worn: [own.id], score: 3 });
    await repo.erasePage(p.id, analysis);
    expect(await repo.setWorn(p.id, [own.id])).toBe(false);
    await repo.refreshPageScore(p.id);
    expect(await repo.getPageBySlug(p.slug)).toBeNull();
  });
  test('parallel gift, manual wear and hide operations preserve every committed change', async () => {
    const p = await repo.createPage(pageFixture({ slug: newSlug() }));
    const hats = await Promise.all((['N', 'R', 'SR'] as const).map(rarity => repo.createHat(hatFixture({ rarity }))));
    const give = (i: number) => repo.createGift(giftFixture({ pageId: p.id, hatId: hats[i]!.id }));
    const first = await give(0);
    expect(await repo.setWorn(p.id, [first.id])).toBe(true);
    const [a, b] = await Promise.all([give(1), give(2)]);
    const page = (await repo.getPageBySlug(p.slug))!;
    expect(page.score).toBe(14);
    expect(new Set(page.worn)).toEqual(new Set([first.id, a.id, b.id]));
    await Promise.all([
      repo.setWorn(p.id, [b.id, a.id], { worn: page.worn, visible: [first.id, a.id, b.id] }),
      repo.setGiftStatus(a.id, 'hidden'),
      repo.refreshPageScore(p.id),
    ]);
    const after = (await repo.getPageBySlug(p.slug))!;
    expect(after.score).toBe(11);
    expect(after.worn).not.toContain(a.id);
    expect(after.worn).toContain(b.id);
  });
  test('page reports keep the first network per device and cannot outlive the page', async () => {
    const p = await repo.createPage(pageFixture({ slug: newSlug() }));
    expect(await repo.addPageReport(p.id, 'a', 'ip1')).toEqual({ devices: 1, ips: 1 });
    expect(await repo.addPageReport(p.id, 'a', 'ip2')).toEqual({ devices: 1, ips: 1 });
    expect(await repo.addPageReport(p.id, 'b', 'ip1')).toEqual({ devices: 2, ips: 1 });
    expect(await repo.addPageReport(p.id, 'c', null)).toEqual({ devices: 3, ips: 2 });
    expect(await repo.addPageReport(p.id, 'd', null)).toEqual({ devices: 4, ips: 2 });
    await repo.erasePage(p.id, analysis);
    expect(await repo.addPageReport(p.id, 'e', 'ip3')).toBeNull();
  });
  test('a page keeps its ref', async () => {
    const slug = newSlug();
    await repo.createPage(pageFixture({ slug, ref: 'friend1' }));
    expect((await repo.getPageBySlug(slug))!.ref).toBe('friend1');
  });
  test('percentile is the share of scored pages below a score, ignoring score 0 and deleted pages', async () => {
    // The shared database may hold other pages, so this runs on the pages' relative effect: it adds known scores and compares.
    const before = await repo.percentile(1_000_000_000);
    const made = await Promise.all([0, 5, 10, 40].map(async (score) => {
      const p = await repo.createPage(pageFixture({ slug: newSlug() })); await repo.setPageScore(p.id, score); return p;
    }));
    if (before === null) {
      // empty (or all zero) database: the numbers are exact
      expect(await repo.percentile(10)).toBeCloseTo(1 / 3);
      expect(await repo.percentile(1)).toBe(0);
      expect(await repo.percentile(1_000_000_000)).toBe(1);
    } else {
      expect(await repo.percentile(1)).toBeGreaterThanOrEqual(0);
    }
    const deleted = made[3]!;
    await repo.erasePage(deleted.id, analysis);
    if (before === null) expect(await repo.percentile(10)).toBeCloseTo(1 / 2);
  });
  test('admit: a check without kind, sinceMs or max rejects, and so does a budget without a window or amount', async () => {
    const event = { kind: 'try' };
    const bad = (o: object) => ({ name: 'x', kind: 'try', sinceMs: 60_000, max: 5, ...o });
    await expect(repo.admit({ checks: [bad({ kind: undefined })] as never, event })).rejects.toThrow();
    await expect(repo.admit({ checks: [bad({ sinceMs: undefined })] as never, event })).rejects.toThrow();
    await expect(repo.admit({ checks: [bad({ max: undefined })] as never, event })).rejects.toThrow();
    await expect(repo.admit({ checks: [], budget: { maxUsd: 1 } as never, event })).rejects.toThrow();
    await expect(repo.admit({ checks: [], budget: { sinceMs: 60_000 } as never, event })).rejects.toThrow();
  });
  test('createGift with a page cap: 20 parallel gifts against a cap of 3 create exactly 3', async () => {
    const { pageId } = await parents(repo);
    const hatIds = await Promise.all(Array.from({ length: 20 }, async () => (await repo.createHat(hatFixture())).id));
    const got = await Promise.allSettled(hatIds.map((hatId) => repo.createGift(giftFixture({ pageId, hatId }), 3)));
    expect(got.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(got.every((r) => r.status === 'fulfilled' || r.reason instanceof PageFullError)).toBe(true);
    expect(await repo.countVisibleGifts(pageId)).toBe(3);
  });
  test('createGift once: 20 parallel gifts of different hats from one device leave exactly one; without once all 20', async () => {
    const { pageId } = await parents(repo);
    const dev = `d-${rand(8)}`;
    const hats = () => Promise.all(Array.from({ length: 20 }, async () => (await repo.createHat(hatFixture({ deviceId: dev }))).id));
    const got = await Promise.allSettled((await hats()).map((hatId) => repo.createGift(giftFixture({ pageId, hatId, deviceId: dev }), 100, true)));
    const made = got.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    expect(made).toHaveLength(1);
    for (const r of got) if (r.status === 'rejected') {
      expect(r.reason).toBeInstanceOf(AlreadyGaveError);
      expect((r.reason as AlreadyGaveError).existing.id).toBe(made[0]!.id);
    }
    expect((await repo.listGifts(pageId)).filter((g) => g.deviceId === dev)).toHaveLength(1);

    const { pageId: other } = await parents(repo);
    const page2 = _name === 'memory' ? 'p2' : other;
    const all = await Promise.allSettled((await hats()).map((hatId) => repo.createGift(giftFixture({ pageId: page2, hatId, deviceId: dev }), 100)));
    expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(20);
    expect(await repo.countVisibleGifts(page2)).toBe(20);
  });
  test('createGift once: a self gift or a hidden gift of the device does not block; the refusal comes before the page cap', async () => {
    const { pageId, hatId } = await parents(repo);
    const dev = `d-${rand(8)}`;
    const hat = async () => (await repo.createHat(hatFixture({ deviceId: dev }))).id;
    await repo.createGift(giftFixture({ pageId, hatId, deviceId: dev, self: true }), 1, true);
    const hidden = await repo.createGift(giftFixture({ pageId, hatId: await hat(), deviceId: dev }), 1, true);
    await repo.setGiftStatus(hidden.id, 'hidden');
    const kept = await repo.createGift(giftFixture({ pageId, hatId: await hat(), deviceId: dev }), 1, true);
    expect(kept.self).toBe(false);
    // the page is now full (cap 1), but a second gift of this device is answered already-gave, with the kept gift
    await expect(repo.createGift(giftFixture({ pageId, hatId: await hat(), deviceId: dev }), 1, true)).rejects.toMatchObject({ name: 'AlreadyGaveError', existing: { id: kept.id } });
    await expect(repo.createGift(giftFixture({ pageId, hatId: await hat(), deviceId: `d-${rand(8)}` }), 1, true)).rejects.toBeInstanceOf(PageFullError);
  });
});

describe('memory repo extras', () => {
  test('percentile is null while no page has a score', async () => {
    const repo = makeMemoryRepo();
    expect(await repo.percentile(5)).toBeNull();
    const p = await repo.createPage(pageFixture());
    expect(await repo.percentile(5)).toBeNull();
    await repo.setPageScore(p.id, 3);
    expect(await repo.percentile(5)).toBe(1);
    expect(await repo.percentile(3)).toBe(0);
  });
  test('findReadyHats is newest first; jobs and hats update', async () => {
    const repo = makeMemoryRepo();
    const a = await repo.createHat(hatFixture({ sourceHash: 'x', status: 'ready' }));
    await new Promise((r) => setTimeout(r, 2));
    const b = await repo.createHat(hatFixture({ sourceHash: 'x', status: 'ready' }));
    expect((await repo.findReadyHats('x')).map((h) => h.id)).toEqual([b.id, a.id]);
    expect((await repo.findReadyHats('x', undefined, 1)).map(h => h.id)).toEqual([b.id]);
    await repo.updateHat(a.id, { status: 'failed' });
    expect((await repo.getHat(a.id))!.status).toBe('failed');
    const j = await repo.createJob(a.id);
    await repo.updateJob(j.id, { status: 'done', costUsd: 0.1 });
    expect(await repo.getJob(j.id)).toMatchObject({ status: 'done', costUsd: 0.1 });
  });
});
