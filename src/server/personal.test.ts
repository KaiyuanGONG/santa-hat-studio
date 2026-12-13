import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { TRIES_PER_PAGE } from '@/shared/limits';
import { changeHat, hangers, isStarter, mainGift, sampleTier } from '@/shared/display';
import { PRESETS } from '@/shared/hats/kit';
import { customDesign, SHAPES } from '@/shared/hats/custom';
import { setAIForTests } from './ai';
import { mockAI } from './ai/mock';
import { resetEnvForTests } from './env';
import { createGift } from './gifts';
import { createPage, getPublicPage, setDisplay } from './pages';
import { makeHat, type HatSource } from './hats';
import { readJob } from './jobs';
import { getRepo, resetMemoryRepo } from './repo';
import { resetMemoryStorage } from './storage';
import { attachPersonalHat, sewingBasket } from './personal';
import { personalDevice, PERSONAL_SCOPE } from './personalScope';
import { DAY_MS, triesUsed } from './limits';
import { sourceWord } from './public';
import { rollRarity } from './rarity';

let photo: Buffer;
const source: HatSource = { type: 'word', word: 'hot tea' };
const options = () => ({ device: 'a', ipHash: 'ip', slug: '', source, personal: {} as Parameters<typeof customDesign>[1], jobId: crypto.randomUUID() });
const makePage = () => createPage({ name: 'Mo', avatar: photo, device: 'a', locale: 'en' });
beforeAll(async () => {
  photo = await sharp({ create: { width: 256, height: 256, channels: 3, background: '#2d6871' } }).jpeg().toBuffer();
});
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('unexpected network request'); }));
  vi.stubEnv('REPO', 'memory');
  vi.stubEnv('AI_PROVIDER', 'mock');
  vi.stubEnv('MOCK_AI_DELAY_MS', '0');
  vi.stubEnv('MOCK_AI_FAIL', '0');
  vi.stubEnv('SOFT_BUDGET_USD', '30');
  resetEnvForTests(); resetMemoryRepo(); resetMemoryStorage(); setAIForTests(mockAI());
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); setAIForTests(null); resetEnvForTests();
});

async function knit(o: Parameters<typeof makeHat>[0]) {
  const queued: (() => Promise<void>)[] = [];
  const res = await makeHat(o, { schedule: run => queued.push(run) });
  await Promise.all(queued.map(run => run()));
  return res.jobId ? (await readJob(res.jobId, o.device)).hat : res.hat;
}

test('self-knit without a page, no public entry until the owner explicitly attaches it, no friend points', async () => {
  const config = { ...options(), personal: { shape: 'beret', yarn: 'pine' } } as const;
  const hat = await knit(config);
  expect(hat).toMatchObject({ status: 'ready', word: 'hot tea', spec: { shape: 'beret', body: '#146152' } });
  expect(hat.rarity).toBe(rollRarity('word', 'word:hot tea', 'a'));
  expect((await getRepo().getHat(hat.id))?.deviceId).toBe(personalDevice('a'));
  expect((await sewingBasket('a')).hats).toEqual([hat]);
  expect((await sewingBasket('b')).hats).toEqual([]);
  expect((await sewingBasket(null)).hats).toEqual([]);
  await expect(readJob(config.jobId, 'b')).rejects.toMatchObject({ code: 'not_found' });
  const again = await knit(config);
  expect(again.id).toBe(hat.id);
  expect(await triesUsed('a', PERSONAL_SCOPE)).toBe(1);

  const { page, ownerToken } = await makePage();
  const slug = page.slug;
  expect(page.gifts).toHaveLength(1);
  const arg = { slug, token: ownerToken, id: hat.id, device: 'a', ipHash: 'ip' };
  await expect(attachPersonalHat({ ...arg, device: 'b' })).rejects.toMatchObject({ code: 'not_found' });
  await expect(attachPersonalHat({ ...arg, token: 'wrong' })).rejects.toMatchObject({ code: 'forbidden' });
  await expect(createGift({ slug, device: 'a', hatId: hat.id, ipHash: 'ip', giverName: '', message: '' }))
    .rejects.toMatchObject({ code: 'forbidden' });
  const [first, second] = await Promise.all([attachPersonalHat(arg), attachPersonalHat(arg)]);
  expect(first).toEqual(second);
  expect(first.self).toBe(true);
  expect(isStarter(first)).toBe(false);
  expect(sampleTier(first)).toBeNull();
  const custom = (await getPublicPage(slug))!;
  expect(custom).toMatchObject({ score: 0, giftCount: 0, viewer: { gave: null } });
  expect(custom.gifts).toHaveLength(2);
  await setDisplay(slug, ownerToken, { main: first.id, fit: null, featured: [], starter: 'night' });
  const wearing = (await getPublicPage(slug))!;
  expect(mainGift(wearing)?.hat.id).toBe(hat.id);
  const starter = wearing.gifts.find(isStarter)!;
  const display = changeHat(wearing, starter.id, 'pine');
  expect(display.featured).toContain(first.id);
  expect(hangers({ ...wearing, display })[0].gift.hat).toEqual(hat);
  expect(await getRepo().countEvents({ kind: 'gift', sinceMs: DAY_MS })).toBe(0);
});

test('same design reuses artwork across devices, changing the yarn changes the artwork but not the roll', async () => {
  const opts = options();
  const first = await knit({ ...opts, personal: { shape: 'earflap', yarn: 'pine' } });
  const reused = await knit({ ...options(), device: 'b', personal: { shape: 'earflap', yarn: 'pine' } });
  expect(first.image?.url).toEqual(reused.image?.url);
  expect(reused.word).toBe(first.word);
  expect(first.id).not.toBe(reused.id);
  const another = await knit({ ...options(), personal: { shape: 'earflap', yarn: 'berry' } });
  expect(another.rarity).toBe(first.rarity);
  expect(another.image?.url).not.toBe(first.image?.url);
  expect(await getRepo().countEvents({ kind: 'gen', sinceMs: DAY_MS })).toBe(2);
});

test('a material photo is a personal source and not an upload to a public page', async () => {
  const hat = await knit({ ...options(), source: { type: 'avatar', bytes: photo }, personal: { shape: 'fisherman' } });
  expect(hat).toMatchObject({ source: 'avatar', spec: { shape: 'fisherman' }, status: 'ready' });
  expect((await sewingBasket('a')).hats[0]).toEqual(hat);
  const other = await createPage({ name: 'Kim', avatar: photo, device: 'b', locale: 'en' });
  await expect(createGift({ slug: other.page.slug, device: 'a', hatId: hat.id, ipHash: 'ip', giverName: '', message: '' }))
    .rejects.toMatchObject({ code: 'forbidden' });
});

test('personal scope is isolated from owner-as-friend, operator overrides and free presets', async () => {
  const { page } = await makePage();
  await expect(makeHat({ ...options(), slug: page.slug, personal: undefined })).rejects.toMatchObject({ code: 'forbidden' });
  for (const extra of [{ slug: page.slug }, { source: { type: 'preset', id: 'classic' } }, { rarity: 'UR' }, { jobId: undefined }] as const) {
    await expect(makeHat({ ...options(), ...extra })).rejects.toMatchObject({ code: 'bad_input' });
  }
  expect(await triesUsed('a', PERSONAL_SCOPE)).toBe(0);
});

test('tries for a browser span all personal designs, roll over in 24 hours and never consume a friend try', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  for (let i = 0; i < TRIES_PER_PAGE; i++) await makeHat(options(), { schedule: () => {} });
  expect((await sewingBasket('a')).triesLeft).toBe(0);
  await expect(makeHat(options())).rejects.toMatchObject({ code: 'tries_exhausted' });
  expect(await triesUsed('a', 'other-page')).toBe(0);
  vi.setSystemTime(Date.now() + DAY_MS + 100);
  expect((await sewingBasket('a')).triesLeft).toBe(TRIES_PER_PAGE);
});

test('typed choices leave the original and legacy cache classifiers intact', () => {
  expect(customDesign(PRESETS.classic, {})).toBe(PRESETS.classic);
  for (const shape of SHAPES) expect(customDesign(PRESETS.night, { shape }).shape).toBe(shape);
  for (const prefix of ['word:', 'wordcopy:', 'copy:word:', 'knit:beanie:auto:word:', 'copy:knit:auto:lake:word:']) {
    expect(sourceWord(prefix + 'a:bc')).toBe('a:bc');
  }
  expect(sourceWord('knit:beanie:pine:123abc')).toBeUndefined();
});
