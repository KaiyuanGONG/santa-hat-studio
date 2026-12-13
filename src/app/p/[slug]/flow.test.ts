import { PRESETS } from '@/shared/hats/kit';
import type { PublicGift, PublicHat } from '@/shared/types';
import { reduce, type Flow } from './flow';

const kit: PublicHat = { id: 'h1', spec: PRESETS.gold, image: null, status: 'ready', source: 'preset', rarity: 'N' };
const ai: PublicHat = { id: 'h2', spec: PRESETS.gold, status: 'ready', source: 'word', word: '暴富', rarity: 'SR', image: { url: '/img/h/1.webp', w: 300, h: 300, ax: 150, ay: 300, bw: 300 } };
const gift: PublicGift = { id: 'g1', hat: ai, giverName: '阿柴', message: '', createdAt: '2026-12-11T00:00:00Z', self: false };

test('AI path', () => {
  let f: Flow = { step: 'pick' };
  f = reduce(f, { type: 'choseAi' }); expect(f.step).toBe('opening');
  f = reduce(f, { type: 'opened', hat: ai }); expect(f).toMatchObject({ step: 'reveal', hat: { rarity: 'SR' } });
  f = reduce(f, { type: 'putOn' }); expect(f.step).toBe('aim');
  f = reduce(f, { type: 'landed' }); expect(f.step).toBe('sign');
  f = reduce(f, { type: 'sent', gift }); expect(f.step).toBe('done');
});
test('preset path skips the opening', () => {
  expect(reduce({ step: 'pick' }, { type: 'chosePreset', hat: kit })).toMatchObject({ step: 'aim' });
});
test('failure and stray events', () => {
  expect(reduce({ step: 'opening' }, { type: 'makeFailed' }).step).toBe('view');
  expect(reduce({ step: 'view' }, { type: 'opened', hat: ai }).step).toBe('view');
  expect(reduce({ step: 'done', gift }, { type: 'landed' }).step).toBe('done');
});

test('the whole loop from view and back: the hat in hand is carried through aim and sign', () => {
  let f: Flow = { step: 'view' };
  f = reduce(f, { type: 'openPick' }); expect(f).toEqual({ step: 'pick' });
  f = reduce(f, { type: 'chosePreset', hat: kit }); expect(f).toEqual({ step: 'aim', hat: kit });
  f = reduce(f, { type: 'landed' }); expect(f).toEqual({ step: 'sign', hat: kit });
  f = reduce(f, { type: 'sent', gift }); expect(f).toEqual({ step: 'done', gift });
  f = reduce(f, { type: 'again' }); expect(f).toEqual({ step: 'view' });
});

test('closing: the pick sheet and the opening go back to view, a hat in reveal, aim or sign is withdrawn; done ignores it', () => {
  expect(reduce({ step: 'pick' }, { type: 'closeSheet' })).toEqual({ step: 'view' });
  expect(reduce({ step: 'opening' }, { type: 'closeSheet' })).toEqual({ step: 'view' });       // 「不织了」
  expect(reduce({ step: 'reveal', hat: ai }, { type: 'closeSheet' })).toEqual({ step: 'view' });
  expect(reduce({ step: 'aim', hat: kit }, { type: 'closeSheet' })).toEqual({ step: 'view' });
  expect(reduce({ step: 'sign', hat: kit }, { type: 'closeSheet' })).toEqual({ step: 'view' });
  expect(reduce({ step: 'done', gift }, { type: 'closeSheet' }).step).toBe('done');
});

test('the pick sheet opens from view, aim and the reveal card ("another one"); never while knitting, signing or on the done sheet', () => {
  expect(reduce({ step: 'aim', hat: kit }, { type: 'openPick' })).toEqual({ step: 'pick' });
  expect(reduce({ step: 'reveal', hat: ai }, { type: 'openPick' })).toEqual({ step: 'pick' });
  for (const f of [{ step: 'opening' }, { step: 'sign', hat: kit }, { step: 'done', gift }] as Flow[]) expect(reduce(f, { type: 'openPick' })).toBe(f);
});

test('a choice only counts from the open pick sheet (a double tap makes one hat)', () => {
  for (const f of [{ step: 'view' }, { step: 'opening' }, { step: 'aim', hat: kit }, { step: 'reveal', hat: ai }] as Flow[]) {
    expect(reduce(f, { type: 'chosePreset', hat: kit })).toBe(f);
    expect(reduce(f, { type: 'choseAi' })).toBe(f);
  }
});

test('late answers for an opening that was cancelled are ignored', () => {
  const pick: Flow = { step: 'pick' };
  expect(reduce(pick, { type: 'opened', hat: ai })).toBe(pick);
  expect(reduce(pick, { type: 'makeFailed' })).toBe(pick);
  const aim: Flow = { step: 'aim', hat: kit };
  expect(reduce(aim, { type: 'makeFailed' })).toBe(aim);   // a preset whose server call failed is withdrawn with closeSheet
  expect(reduce(aim, { type: 'opened', hat: ai })).toBe(aim);
});

test('stray putOn, landed, sent and again are ignored', () => {
  for (const f of [{ step: 'view' }, { step: 'pick' }, { step: 'opening' }, { step: 'aim', hat: kit }] as Flow[]) expect(reduce(f, { type: 'putOn' })).toBe(f);
  expect(reduce({ step: 'reveal', hat: ai }, { type: 'landed' }).step).toBe('reveal');
  expect(reduce({ step: 'aim', hat: kit }, { type: 'sent', gift }).step).toBe('aim');
  expect(reduce({ step: 'view' }, { type: 'sent', gift })).toEqual({ step: 'view' });
  expect(reduce({ step: 'sign', hat: kit }, { type: 'again' }).step).toBe('sign');
});

test('a hat that landed while its card was coming up: reveal ignores the landing, putOn then landed goes on to signing', () => {
  const revealed: Flow = { step: 'reveal', hat: ai };
  expect(reduce(revealed, { type: 'landed' })).toBe(revealed);            // the page remembers the landing instead
  let f = reduce(revealed, { type: 'putOn' });
  f = reduce(f, { type: 'landed' });                                       // what putOn dispatches for a hat that already landed
  expect(f).toEqual({ step: 'sign', hat: ai });
});
