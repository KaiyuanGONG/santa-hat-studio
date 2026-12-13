import { PRESETS } from '@/shared/hats/kit';
import type { PublicGift, PublicPage } from '@/shared/types';
import { bestFirst, bestTier, galleryOrder, galleryStats, givenGift, hasGift, newerCount, shownPercent, toggleWorn, withGift, withoutGift, withSentGift, withWorn, wornGifts } from './pageData';

const gift = (id: string, msg = ''): PublicGift => ({ id, hat: { id: 'h' + id, spec: PRESETS.gold, image: null, status: 'ready', source: 'preset', rarity: 'N' }, giverName: 'g', message: msg, createdAt: '', self: false });
const page = (ids: string[], worn = ids.slice(-3)): PublicPage => ({ slug: 's', name: 'n', avatarUrl: '/a', anchor: { x: 0.5, y: 0.4, w: 0.6, tilt: 0, corner: false }, palette: {} as PublicPage['palette'], gifts: ids.map(i => gift(i)), worn, giftCount: ids.length, score: 0, percentile: null, viewer: { gave: null, triesLeft: 3, admin: false } });

test('a gift the server already had (deduplicated) is recognised', () => {
  const p = page(['g1', 'g2']);
  expect(hasGift(p, gift('g1', 'a new note'))).toBe(true);
  expect(hasGift(p, gift('g3'))).toBe(false);
});
test('withGift adds a new gift, counts it and wears the newest three', () => {
  const p = withGift(page(['g1', 'g2', 'g3']), gift('g4'));
  expect(p.gifts.map(g => g.id)).toEqual(['g1', 'g2', 'g3', 'g4']);
  expect(p.giftCount).toBe(4);
  expect(p.worn).toEqual(['g2', 'g3', 'g4']);
  const again = withGift(p, gift('g4'));
  expect(again.giftCount).toBe(4);
});
test('withoutGift takes it off the page and the head, and out of the (visible) count; wornGifts follows worn order', () => {
  const p = withoutGift(page(['g1', 'g2']), 'g1');
  expect(p.gifts.map(g => g.id)).toEqual(['g2']);
  expect(p.worn).toEqual(['g2']);
  expect(p.giftCount).toBe(1);
  expect(withoutGift(p, 'gone').giftCount).toBe(1);
  expect(wornGifts(page(['g1', 'g2', 'g3'], ['g3', 'g1', 'gone'])).map(g => g.id)).toEqual(['g3', 'g1']);
});

test('the full stack keeps the selected starter even when a friend hat is on top', () => {
  const p = page(['self', 'friend']);
  p.gifts[0].self = true;
  p.display = { main: 'friend', starter: 'night', featured: [], fit: null };
  const stack = wornGifts(p);
  expect(stack[0].hat.image?.url).toBe('/knits/night.webp');
  expect(stack[0].hat.rarity).toBe('N');
  expect(stack[1]).toBe(p.gifts[1]);
});

test('givenGift: the visitor\'s own gift while it is on the page; none when they gave nothing or the owner took it off', () => {
  const p = page(['g1', 'g2']);
  expect(givenGift(p)).toBeNull();
  expect(givenGift({ ...p, viewer: { ...p.viewer, gave: 'g2' } })?.id).toBe('g2');
  expect(givenGift({ ...p, viewer: { ...p.viewer, gave: 'gone' } })).toBeNull();
  expect(givenGift(withoutGift({ ...p, viewer: { ...p.viewer, gave: 'g2' } }, 'g2'))).toBeNull();
});
test('withSentGift adds the gift and remembers it as the visitor\'s, keeping the rest of the viewer', () => {
  const p = withSentGift({ ...page(['g1']), viewer: { gave: null, triesLeft: 2, admin: false } }, gift('g9'));
  expect(p.gifts.map(g => g.id)).toEqual(['g1', 'g9']);
  expect(p.viewer).toEqual({ gave: 'g9', triesLeft: 2, admin: false });
  expect(givenGift(p)?.id).toBe('g9');
});

test('newerCount: a late answer to an older request never replaces a newer tries count', () => {
  let c = { seq: 0, n: 3 };
  c = newerCount(c, 2, 1);                 // the second make answered first: 1 left
  expect(c).toEqual({ seq: 2, n: 1 });
  expect(newerCount(c, 1, 2)).toBe(c);     // the first make's late answer (2 left) is ignored
  expect(newerCount(c, 2, 0)).toBe(c);     // the same request cannot answer twice
  expect(newerCount(c, 3, 3)).toEqual({ seq: 3, n: 3 });   // a fresh page read sent later wins
});

const tiered = (id: string, rarity: PublicGift['hat']['rarity'], self = false): PublicGift => ({ ...gift(id), hat: { ...gift(id).hat, rarity }, self });

test('toggleWorn: wearing a fourth hat puts it on top and drops the bottom one; taking one off shortens the list', () => {
  const p = page(['g1', 'g2', 'g3', 'g4'], ['g1', 'g2', 'g3']);
  expect(toggleWorn(p, 'g4')).toEqual(['g2', 'g3', 'g4']);
  expect(toggleWorn(p, 'g2')).toEqual(['g1', 'g3']);
  expect(toggleWorn({ ...p, worn: ['g2'] }, 'g2')).toEqual([]);                 // the head may end up bare
  expect(toggleWorn({ ...p, worn: [] }, 'g1')).toEqual(['g1']);
  expect(toggleWorn({ ...p, worn: ['g1'] }, 'g3')).toEqual(['g1', 'g3']);       // below the limit nothing is dropped
});
test('toggleWorn ignores an id that is not a gift of the page, and never keeps ids that are gone', () => {
  const p = page(['g1', 'g2'], ['g1', 'g2']);
  expect(toggleWorn(p, 'nope')).toEqual(['g1', 'g2']);
  expect(toggleWorn(page(['g1', 'g2', 'g3'], ['gone', 'g1', 'g2']), 'g3')).toEqual(['g1', 'g2', 'g3']);
});
test('withWorn replaces the worn list and nothing else', () => {
  const p = page(['g1', 'g2']);
  const q = withWorn(p, ['g2']);
  expect(q.worn).toEqual(['g2']);
  expect(q.gifts).toBe(p.gifts);
  expect(q.giftCount).toBe(p.giftCount);
});

test('galleryStats counts friends\' hats per tier and scores them; the owner\'s own hat counts for nothing', () => {
  const p = { ...page([]), gifts: [tiered('self', 'UR', true), tiered('a', 'N'), tiered('b', 'SSR'), tiered('c', 'R'), tiered('d', 'SSR')] };
  const s = galleryStats(p);
  expect(s.friends).toBe(4);
  expect(s.counts).toEqual({ N: 1, R: 1, SR: 0, SSR: 2, UR: 0 });
  expect(s.score).toBe(1 + 40 + 3 + 40);
  expect(galleryStats({ ...page([]), gifts: [tiered('self', 'N', true)] })).toEqual({ friends: 0, score: 0, counts: { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 } });
});
test('galleryOrder: newest first, the owner\'s own hat last', () => {
  const p = { ...page([]), gifts: [tiered('self', 'N', true), tiered('a', 'N'), tiered('b', 'R'), tiered('c', 'N')] };
  expect(galleryOrder(p).map(g => g.id)).toEqual(['c', 'b', 'a', 'self']);
});
test('bestTier: the highest tier among friends\' hats, none on a page without them', () => {
  expect(bestTier({ ...page([]), gifts: [tiered('self', 'UR', true), tiered('a', 'R'), tiered('b', 'SSR'), tiered('c', 'N')] })).toBe('SSR');
  expect(bestTier({ ...page([]), gifts: [tiered('self', 'UR', true)] })).toBeNull();
});
test('bestFirst: the tiers that have hats, highest first, with their counts', () => {
  expect(bestFirst({ N: 3, R: 0, SR: 1, SSR: 0, UR: 2 })).toEqual([['UR', 2], ['SR', 1], ['N', 3]]);
  expect(bestFirst({ N: 0, R: 0, SR: 0, SSR: 0, UR: 0 })).toEqual([]);
});

test('withGift wears the new gift on top of the list the page wears, as the server does', () => {
  expect(withGift(page(['g1', 'g2'], ['g1']), gift('g3')).worn).toEqual(['g1', 'g3']);
  expect(withGift(page(['g1', 'g2', 'g3', 'g4'], ['g1', 'g2', 'g4']), gift('g5')).worn).toEqual(['g2', 'g4', 'g5']);
  expect(withGift(page(['g1'], []), gift('g2')).worn).toEqual(['g2']);
  expect(withGift(page(['g1', 'g2'], ['g1']), gift('g2')).worn).toEqual(['g1']);    // already on the page: the head is unchanged
});
test('shownPercent: a whole percent, hidden when there is none or it is below 1 %', () => {
  expect(shownPercent(null)).toBeNull();
  expect(shownPercent(0)).toBeNull();
  expect(shownPercent(0.009)).toBeNull();
  expect(shownPercent(0.01)).toBe(1);
  expect(shownPercent(0.876)).toBe(87);
});

test('removing a gift invalidates the percentile immediately and excludes the starter hat', () => {
  const start = { ...page(['friend', 'self']), giftCount: 1, percentile: 0.9 };
  start.gifts[1]!.self = true;
  const noStarter = withoutGift(start, 'self');
  expect(noStarter.giftCount).toBe(1);
  const cleared = withoutGift(start, 'friend');
  expect(cleared).toMatchObject({ score: 0, giftCount: 0, percentile: null });
});
