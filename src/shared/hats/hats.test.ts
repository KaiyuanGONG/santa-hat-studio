import { derive } from '@/shared/palette';
import { hatFromWord } from './fromWord';
import { hatFromTraits } from './fromTraits';
import { hatGeometry, spriteKey } from './render';
import { PRESETS, hash } from './kit';
import { customDesign, SHAPES } from './custom';
import { knitIdea } from './ideas';
import { WORD_MAX } from '../limits';
import { graphemes } from '../text';

test('word hats', () => {
  expect(hatFromWord('暴富')).toMatchObject({ id: 'gold', name: '「暴富」帽', from: '「暴富」' });
  expect(hatFromWord('')).toMatchObject({ id: 'classic' });
  const a = hatFromWord('不加班'), b = hatFromWord('不加班');
  expect(a).toEqual(b); expect(a.id.startsWith('w')).toBe(true); expect(a.name).toBe('「不加班」帽');
});

test.each([
  ['橘猫开会', 'Cat nap', 'earflap', '#F1DEC0'],
  ['草莓牛奶', 'Berries', 'beret', '#F3BBC4'],
  ['今天不上班', 'Off duty', 'beanie', '#233558'],
  ['嘴硬心软', 'Softie', 'fisherman', '#843246'],
  ['夜猫子', 'Up late', 'beanie', '#493663'],
  ['显眼包', 'Goofball', 'pointy', '#BC2239'],
] as const)('both languages keep the %s palette and motif through each cut', (zh, en, original, body) => {
  const idea = knitIdea(zh)!;
  expect(idea).toMatchObject({ shape: original, body });
  expect(idea.pattern).not.toBe('plain');
  for (const word of [zh, en]) {
    expect(graphemes(word).length).toBeLessThanOrEqual(WORD_MAX);
    const spec = hatFromWord(word);
    expect(spec).toMatchObject(idea);
    expect(customDesign(spec, { shape: original })).toEqual(spec);
    for (const shape of SHAPES) {
      expect(customDesign(spec, { shape })).toMatchObject({
        shape, body, brim: idea.brim, accent: idea.accent, pattern: idea.pattern,
        topper: shape === 'beanie' || shape === 'pointy' ? 'pom' : 'none',
      });
    }
  }
});

test('only whole suggestions are curated, explicit words and yarn remain in control', () => {
  expect(knitIdea('不加班')).toEqual(knitIdea('  OFF   DUTY  '));
  expect(knitIdea('纯绿今天不上班')).toBeUndefined();
  expect(hatFromWord('纯绿今天不上班')).toMatchObject({ pattern: 'plain', body: '#13766A', brim: '#13766A' });
  expect(customDesign(hatFromWord('今天不上班'), { shape: 'beret', yarn: 'pine' }))
    .toMatchObject({ shape: 'beret', body: '#146152', pattern: 'stars', topper: 'none' });
});
test('trait hats', () => {
  const pal = derive('#6F93D2', '#E0A565');
  expect(hatFromTraits('tan dog face, brown ears', pal, 1)).toMatchObject({ topper: 'dog', body: pal.accent, brim: pal.cream });
  expect(hatFromTraits('orange cartoon cat', pal, 1).topper).toBe('cat');
  expect(hatFromTraits('yellow crescent moon, stars', pal, 1)).toMatchObject({ pattern: 'stars', topper: 'star' });
  expect(hatFromTraits('watermelon slice', pal, 4).topper).toBe('pom');
});
test('geometry is deterministic and grows with progress', () => {
  const full = hatGeometry(PRESETS.shiba, 200), again = hatGeometry(PRESETS.shiba, 200), half = hatGeometry(PRESETS.shiba, 200, 0.5);
  expect(full.rows).toBe(16); expect(full.stitches.length).toBeGreaterThan(200); expect(full).toEqual(again);
  expect(half.stitches.length).toBeLessThan(full.stitches.length); expect(half.live).not.toBeNull(); expect(full.live).toBeNull();
  expect(full.stitches.every(s => s.y <= 0)).toBe(true);
});

test('fallback word hats use real list values even when the hash high bit is set', () => {
  const words = Array.from({ length: 400 }, (_, i) => 'qx' + i).filter(w => hash(w) >= 2 ** 31).slice(0, 60);
  expect(words.length).toBeGreaterThanOrEqual(40);
  const pats = ['plain', 'stripes', 'dots', 'fair', 'hearts', 'stars'], tops = ['none', 'pom', 'star'];
  const specs = words.map(w => hatFromWord(w));
  for (const [i, s] of specs.entries()) {
    expect(s.id.startsWith('w')).toBe(true);
    expect(pats).toContain(s.pattern); expect(tops).toContain(s.topper);
    expect(hatFromWord(words[i] as string)).toEqual(s);
  }
  expect(new Set(specs.map(s => s.pattern)).size).toBeGreaterThan(1);
  expect(new Set(specs.map(s => s.topper)).size).toBeGreaterThan(1);
});

test('ordinary words and photo seeds both reach all five current cuts with compatible toppers', () => {
  const palette = derive('#6F93D2', '#E0A565');
  const expected = new Set(['pointy', 'beanie', 'fisherman', 'beret', 'earflap']);
  const words = Array.from({ length: 100 }, (_, i) => hatFromWord('周末' + i));
  const photos = Array.from({ length: 100 }, (_, i) => hatFromTraits('portrait', palette, i));
  expect(new Set(Object.values(PRESETS).map(s => s.shape))).toEqual(expected);
  for (const specs of [words, photos]) {
    expect(new Set(specs.map(s => s.shape))).toEqual(expected);
    for (const spec of specs) {
      if (spec.shape === 'beret' || spec.shape === 'fisherman') expect(spec.topper).toBe('none');
      if (spec.shape === 'pointy') expect(spec.topper).toBe('pom');
      if (spec.shape === 'beanie') expect(['pom', 'star']).toContain(spec.topper);
      if (spec.shape === 'earflap') expect(['pom', 'none']).toContain(spec.topper);
    }
  }
  expect(hatFromTraits('portrait', palette, 17)).toEqual(photos[17]);
  expect(hatFromTraits('dog in a beret', palette, 17)).toMatchObject({ shape: 'beret', topper: 'none' });
});

test('a requested cut, colour or motif takes priority over a random design', () => {
  expect(hatFromWord('素色短帽')).toMatchObject({ shape: 'fisherman', pattern: 'plain', topper: 'none' });
  const plain = hatFromWord('纯黑素色');
  expect(plain.body).toBe(plain.brim);
  expect(hatFromWord('蓝色毛球帽')).toMatchObject({ shape: 'beanie', body: '#315D9C' });
  expect(hatFromWord('彩色提花圣诞帽')).toMatchObject({ shape: 'pointy', pattern: 'fair', topper: 'pom' });
  expect(hatFromWord('beret')).toMatchObject({ shape: 'beret', topper: 'none' });
  expect(hatFromWord('earflap').shape).toBe('earflap');
  expect(hatFromWord('圣诞').id).toBe('classic');
});

test('the cuff, folded tip and legacy tall hat keep their own geometry', () => {
  const size = 240;
  const classic = hatGeometry(PRESETS.classic, size);
  const folded = hatGeometry(hatFromWord('撞色圣诞帽'), size);
  const tall = hatGeometry({ ...PRESETS.girl, shape: 'tall' }, size);
  expect(tall.rows).toBe(18);
  expect(classic.rows).toBe(21);
  expect(folded.topperAt.x).toBeGreaterThan(classic.topperAt.x);
  expect(folded.topperAt.y).toBeGreaterThan(Math.min(...folded.stitches.map(s => s.y)));
  expect(hatGeometry(PRESETS.gold, size).brimRows).toBeGreaterThan(classic.brimRows);
  expect(hatGeometry(PRESETS.love, size).brimRows).toBeLessThan(classic.brimRows);
  for (const spec of [...Object.values(PRESETS), hatFromWord('彩色圣诞帽')]) {
    const full = hatGeometry(spec, size);
    const half = hatGeometry(spec, size, 0.5);
    expect(half.stitches).toEqual(full.stitches.slice(0, half.stitches.length));
    expect(full.stitches.every(s => Math.abs(s.x) < full.ax && s.y > -full.ay && s.y <= 0)).toBe(true);
  }
});
test('sprite key follows drawing fields, not id', () => {
  const a = PRESETS.shiba;
  expect(spriteKey({ ...a, body: '#000000' }, 100)).not.toBe(spriteKey(a, 100));
  expect(spriteKey({ ...a, id: 'other', name: 'x' }, 100)).toBe(spriteKey(a, 100));
  expect(spriteKey(a, 100.2)).toBe(spriteKey(a, 100.4));
  expect(spriteKey(a, 100)).not.toBe(spriteKey(a, 120));
});
