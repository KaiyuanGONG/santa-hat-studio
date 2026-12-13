import { hatCardCopy } from './hatCardCopy';
import { LOCALES, t, type Locale } from '@/shared/messages';
import { kitPerks, otherPerks, photoRecipes, wordRecipes } from '@/shared/messages/hatPerks';
import { PRESETS } from '@/shared/hats/kit';
import { hatFromWord } from '@/shared/hats/fromWord';
import { WORD_MAX } from '@/shared/limits';
import { STARTERS, type PublicHat } from '@/shared/types';

const wordHat = (word: string): PublicHat => ({
  id: 'preview', word, spec: hatFromWord(word), source: 'word', status: 'ready', image: null, rarity: 'R',
});
const copy = (h: PublicHat, name: string | null = null, locale: Locale = 'zh-CN') =>
  hatCardCopy(h, name, locale, (key, vars) => t(locale, key, vars));

test('every word recipe has a usable trigger that reaches its own line in both languages', () => {
  for (const [word, , phrases] of wordRecipes) {
    expect(word.length).toBeLessThanOrEqual(WORD_MAX);
    for (const locale of LOCALES) {
      const [badge, line, recipe] = phrases[locale];
      expect(copy(wordHat(word), null, locale), word).toEqual({ badge, line, material: t(locale, 'card.material', { material: recipe }) });
    }
  }
});

test('each custom recipe adds up to 100 and both translations agree on the percentages', () => {
  const values = (recipe: string) => Array.from(recipe.matchAll(/(\d+)%/g), m => Number(m[1]));
  for (const pair of [...wordRecipes.map(([, , r]) => r), ...photoRecipes.values()]) {
    const zh = values(pair['zh-CN'][2]);
    expect(zh.reduce((a, b) => a + b, 0)).toBe(100);
    expect(values(pair.en[2])).toEqual(zh);
  }
  expect(Object.keys(kitPerks).sort()).toEqual([...new Set([...Object.keys(PRESETS), ...STARTERS])].sort());
  const all = [...Object.values(kitPerks), ...otherPerks, ...photoRecipes.values(), ...wordRecipes.map(([, , r]) => r)];
  for (const locale of LOCALES) {
    const lines = all.map(r => r[locale][1]);
    expect(new Set(lines).size).toBe(lines.length);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(locale === 'zh-CN' ? 18 : 54);
  }
});

test('specific requests beat broad matches and keep the same perk regardless of signature, device or rarity', () => {
  for (const [word, badge] of [['不加班', '准点隐身'], ['爱你老己', '自己人'], ['男朋友', '局部升温'], ['女朋友', '局部升温'],
    ['心想事成', '免转发'], ['考试', '提前回忆'], ['暴富', '到账提醒'], ['上岸', '轮到你了'], ['帽上加帽', '套娃'],
    ['我请问呢', '余热回收'], ['Ｖ我５０', '全文重点'], ['彩蛋', '暗号正确']]) {
    const hat = wordHat(word);
    expect(copy(hat).badge, word).toBe(badge);
    expect(copy({ ...hat, id: 'new-copy', rarity: 'UR' }, '签名')).toEqual(copy(hat));
  }
  const odd = wordHat('七朵蓝色的云');
  expect(copy(odd).material).toContain(odd.word);
  expect(copy(odd, '')).toEqual(copy({ ...odd, id: 'sent' }, '朋友'));
});

test('photo details come only from the public design, with a neutral fallback for unrecognised photos', () => {
  const hat: PublicHat = { ...wordHat('暴富'), word: undefined, source: 'avatar', spec: { ...PRESETS.cat, id: 't88' } };
  expect(copy(hat).badge).toBe('人猫共用');
  expect(copy(hat, '签名')).toEqual(copy(hat));
  const unknown: PublicHat = { ...hat, spec: { ...PRESETS.classic, id: 't47' } };
  expect(copy(unknown).badge).toBe(copy(unknown, '朋友').badge);
  expect(copy(unknown).line).toBe(copy(unknown, '').line);
  expect(copy(unknown).material).toContain('你的照片');
  expect(copy(unknown, '朋友').material).toContain('朋友的照片');
});

test('a saved bilingual original wins over every matching local phrase without rewriting the signature', () => {
  const h = wordHat('论文');
  h.spec = { ...h.spec, card: {
    'zh-CN': ['终稿现形', '说是终稿，截图里还在改字。', '批注 38% · 截图 24% · 改字 38%'],
    en: ['Final?', 'There are still edits in the screenshot.', 'notes 38% · shot 24% · edits 38%'],
  } };
  expect(copy(h, '小满')).toMatchObject({ badge: '终稿现形', line: '说是终稿，截图里还在改字。' });
  expect(copy(h, 'Sam', 'en')).toMatchObject({ badge: 'Final?', material: expect.stringContaining('notes 38%') });
});
