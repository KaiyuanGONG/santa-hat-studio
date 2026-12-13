import { STYLES, starterGift } from '@/shared/display';
import { PRESETS } from '@/shared/hats/kit';
import { hatFromWord } from '@/shared/hats/fromWord';
import { t } from '@/shared/messages';
import type { PublicHat } from '@/shared/types';
import { cardNumber, christmasLine, giverLabel, hatMaterial, hatTitle, isKnittedName, oddsText, percentText, presetCaption, hatCounts, tierLine, oddsLine } from './labels';

const hat = (o: Partial<PublicHat>): PublicHat => ({ id: 'h', spec: PRESETS.classic, image: null, status: 'ready', source: 'preset', rarity: 'N', ...o });
const zh = (k: Parameters<typeof t>[1], v?: Record<string, string | number>) => t('zh-CN', k, v);

test('hat names come from messages: word, preset, avatar; never spec.name', () => {
  expect(hatTitle(hat({ source: 'word', word: '暴富', spec: hatFromWord('暴富') }), zh)).toBe('「暴富」帽');
  expect(hatTitle(hat({ source: 'word', word: 'xyz', spec: hatFromWord('xyz') }), zh)).toBe('「xyz」帽');
  expect(hatTitle(hat({ source: 'preset', spec: PRESETS.shiba }), zh)).toBe('柴犬帽');
  expect(hatTitle(hat({ source: 'avatar', spec: { ...PRESETS.classic, id: 't12', name: '你的头像帽' } }), zh)).toBe('照片定制帽');
  expect(hatTitle(hat({ source: 'preset', spec: PRESETS.deer }), (k, v) => t('en', k, v))).toBe('Reindeer antlers');
  // a word hat with no word (old row) falls back to the preset name, then the avatar name
  expect(hatTitle(hat({ source: 'word', spec: PRESETS.gold }), zh)).toBe('暴富帽');
});

test('material line: the preset table, else "from" plus yarn', () => {
  expect(hatMaterial(hat({ source: 'preset', spec: PRESETS.gold }), '阿柴', zh)).toBe('配方　暴富的决心 88% · 金币 10% · 运气 2%');
  expect(hatMaterial(hat({ source: 'word', word: '暴富', spec: hatFromWord('暴富') }), '阿柴', zh)).toBe('配方　暴富的决心 88% · 金币 10% · 运气 2%');
  expect(hatMaterial(hat({ source: 'word', word: 'xyz', spec: hatFromWord('xyz') }), '阿柴', zh)).toBe('配方　「xyz」 80% · 毛线 15% · 祝福 5%');
  expect(hatMaterial(hat({ source: 'avatar', spec: { ...PRESETS.classic, id: 't3' } }), '阿柴', zh)).toBe('配方　阿柴的照片 80% · 毛线 15% · 祝福 5%');
});

test('each starter uses the same style for its image, name and recipe', () => {
  for (const style of STYLES) {
    const { hat } = starterGift(style);
    expect(hat.image?.url).toBe('/knits/' + style + '.webp');
    expect(hatTitle(hat, zh)).toBe(zh(`hat.${style}`));
    expect(hatMaterial(hat, '', zh)).toContain(zh(`mat.${style}`));
  }
});

test('card number is 4 digits and stable', () => {
  expect(cardNumber('g1')).toBe(cardNumber('g1'));
  expect(cardNumber('g1')).toBeGreaterThanOrEqual(1000);
  expect(cardNumber('g2')).toBeLessThan(10000);
});

test('days to Christmas in local time; on the day and after, a Christmas line; January counts to next year', () => {
  expect(christmasLine(new Date(2026, 11, 11, 23, 59), zh)).toBe('距圣诞还有 14 天');
  expect(christmasLine(new Date(2026, 11, 24, 0, 1), zh)).toBe('距圣诞还有 1 天');
  expect(christmasLine(new Date(2026, 11, 25, 8), zh)).toBe('今天就是圣诞节');
  expect(christmasLine(new Date(2026, 11, 27), zh)).toBe(zh('page.merryXmas'));
  expect(christmasLine(new Date(2027, 0, 2), zh)).toBe('距圣诞还有 357 天');
  expect(christmasLine(new Date(2027, 2, 30), (k, v) => t('en', k, v))).toBe('270 days to Christmas');   // across the DST change
});

test('a name is knitted into the sweater when it has at most 6 graphemes', () => {
  expect(isKnittedName('小满')).toBe(true);
  expect(isKnittedName('一二三四五六')).toBe(true);
  expect(isKnittedName('一二三四五六七')).toBe(false);
  expect(isKnittedName('👨‍👩‍👧‍👦abcde')).toBe(true);
});

test('the gallery and poster count a starter hat separately', () => {
  expect(hatCounts(1, 2, zh)).toBe('朋友送 1 顶 · 自选 1 顶');
  expect(hatCounts(2, 2, zh)).toBe('朋友送 2 顶');
  expect(hatCounts(0, 1, (k, v) => t('en', k, v))).toBe('0 gifts · 1 starter hat');
  expect(hatCounts(1, 3, (k, v) => t('en', k, v))).toBe('1 gift · 2 starter hats');
});

test('preset tile captions: word-themed hats say where the word came from, the others describe the hat', () => {
  expect(presetCaption('gold', zh)).toBe('来自「暴富」');
  expect(presetCaption('deer', zh)).toBe('来自「驯鹿」');
  expect(presetCaption('shiba', zh)).toBe('毛茸茸的耳朵');
  expect(presetCaption('girl', zh)).toBe('粉色毛球');
  expect(presetCaption('girl', (k, v) => t('en', k, v))).toBe('Pink pom-pom');
});

test('an empty giver name shows the default name in the viewer\'s language', () => {
  expect(giverLabel('阿柴', zh)).toBe('阿柴');
  expect(giverLabel('', zh)).toBe('路过的好心人');
  expect(giverLabel('', (k, v) => t('en', k, v))).toBe('A kind stranger');
  expect(hatMaterial(hat({ source: 'avatar', spec: { ...PRESETS.classic, id: 't3' } }), null, zh)).toContain('你的照片');
  expect(hatMaterial(hat({ source: 'avatar', spec: { ...PRESETS.classic, id: 't3' } }), '', zh)).toBe('配方　路过的好心人的照片 80% · 毛线 15% · 祝福 5%');
});

test('labels work without Intl.Segmenter and never treat inherited names as presets', () => {
  vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
  try {
    expect(isKnittedName('一二三四五六')).toBe(true);
    expect(isKnittedName('一二三四五六七')).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('odds: the published odds of the tier for the source, whole percents without decimals', () => {
  expect(oddsText('preset', 'N')).toBe('100%');
  expect(oddsText('word', 'N')).toBe('74%');
  expect(oddsText('word', 'R')).toBe('22%');
  expect(oddsText('word', 'SR')).toBe('3%');
  expect(oddsText('word', 'SSR')).toBe('0.9%');
  expect(oddsText('word', 'UR')).toBe('0.1%');
  expect(oddsText('avatar', 'R')).toBe('60%');
  expect(oddsText('avatar', 'SR')).toBe('28%');
  expect(oddsText('avatar', 'SSR')).toBe('10%');
  expect(oddsText('avatar', 'UR')).toBe('2%');
});

test('odds: a tier the source cannot produce (old hats, operator-forced tiers) has none', () => {
  expect(oddsText('preset', 'SR')).toBe('');
  expect(oddsText('avatar', 'N')).toBe('');
});

test('percent text: whole numbers bare, others with one decimal', () => {
  expect(percentText(1)).toBe('100%');
  expect(percentText(0.22)).toBe('22%');
  expect(percentText(0.125)).toBe('12.5%');
  expect(percentText(0.0333)).toBe('3.3%');
});

test('tier line: tier name and odds; just the tier name when the source has no odds for it', () => {
  expect(tierLine(hat({ source: 'avatar', rarity: 'SSR' }), zh)).toBe('SSR · 这一档的概率 10%');
  expect(tierLine(hat({ source: 'word', rarity: 'SR' }), zh)).toBe('超稀有 · 这一档的概率 3%');
  expect(tierLine(hat({ source: 'preset', rarity: 'N' }), (k, v) => t('en', k, v))).toBe('Common · 100% chance at this tier');
  expect(tierLine(hat({ source: 'preset', rarity: 'UR' }), zh)).toBe('UR');
  expect(tierLine(hat({ source: 'word', status: 'failed', rarity: 'N' }), zh)).toBe(zh('tier.N'));
});

test('oddsLine lists the tiers a source can give, low to high, with the published odds', () => {
  const nb = (x: string) => x.replace(/(\w) (\d)/g, '$1\u00a0$2');   // tier and percent joined by a no-break space
  expect(oddsLine('avatar')).toBe(nb('R 60% · SR 28% · SSR 10% · UR 2%'));
  expect(oddsLine('word')).toBe(nb('N 74% · R 22% · SR 3% · SSR 0.9% · UR 0.1%'));
  expect(oddsLine('preset')).toBe('N\u00a0100%');
});
