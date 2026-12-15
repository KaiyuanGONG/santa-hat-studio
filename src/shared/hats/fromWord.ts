import type { HatPattern, HatSpec } from '@/shared/types';
import { hsl2hex, shade } from '@/shared/color';
import { knitIdea } from './ideas';
import { PRESETS, hash, hash2, knitStyle, shapeHint, type PresetId } from './kit';

const TABLE: [RegExp, PresetId][] = [
  [/富|钱|财|金|rich|money|gold/i, 'gold'], [/猫|喵|cat/i, 'cat'], [/狗|柴|汪|dog/i, 'shiba'],
  [/星|夜|梦|月|star|night/i, 'night'], [/瓜|夏|melon/i, 'melon'], [/鹿|deer/i, 'deer'],
  [/爱|恋|脱单|心|love/i, 'love'], [/岸|考|编|offer|exam/i, 'shore'], [/经典红帽|圣诞|xmas|santa|christmas/i, 'classic'],
];

const PATTERNS: [RegExp, HatPattern][] = [
  [/简约|极简|素色|纯[色黑白红蓝绿紫黄粉]|素帽|plain|solid|minimal/i, 'plain'],
  [/提花|撞色|彩色|挪威|雪花|fair.?isle|jacquard|colorful|colourful/i, 'fair'],
  [/条纹|stripe/i, 'stripes'], [/波点|圆点|dots/i, 'dots'],
];
const COLOURS: [RegExp, string][] = [
  [/红|\bred\b/i, '#C93246'], [/蓝|\bblue\b/i, '#315D9C'], [/绿|\bgreen\b/i, '#13766A'],
  [/粉|\bpink\b/i, '#E2809B'], [/紫|\bpurple\b/i, '#805895'], [/黄|\byellow\b/i, '#D69822'],
  [/白|\bwhite\b/i, '#F1E5CF'], [/黑|\bblack\b/i, '#373240'],
];

/** A word becomes a hat: a keyword preset, or a hat generated from the word's hash. Deterministic. */
export function hatFromWord(word: string): HatSpec {
  const w = (word || '').trim();
  if (!w) return PRESETS.classic;
  const label = { name: '「' + w + '」帽', from: '「' + w + '」' };
  const idea = knitIdea(w);
  if (idea) return { ...idea, ...label };
  const shape = shapeHint(w), detail = PATTERNS.find(([re]) => re.test(w))?.[1];
  const named = COLOURS.find(([re]) => re.test(w))?.[1];
  if (!detail && (!shape || !named)) {
    const preset = TABLE.find(([re, id]) => (!shape || PRESETS[id].shape === shape) && re.test(w))?.[1];
    if (preset) return { ...PRESETS[preset], ...label };
  }
  const h = hash(w), hue = hash2(h, 3, 0) % 360;
  const style = knitStyle(h, shape ?? (detail === 'plain' ? 'fisherman' : undefined), detail);
  const plain = style.pattern === 'plain', festive = style.shape === 'pointy';
  const body = named ?? hsl2hex(hue, 56 + h % 17, 37 + (h >>> 8) % 16);
  const accent = body === '#F1E5CF' ? '#9D3241' : '#FFF3D6';
  const accent2 = hsl2hex(hue + 145, 78, 64);
  return {
    id: 'w' + h, ...label, ...style, body, accent, accent2, seed: h % 97 + 1,
    topper: shape === 'beanie' ? 'pom' : style.topper,
    brim: plain ? body : festive ? accent : style.shape === 'earflap' ? accent2 : shade(body, -0.25),
    brimStyle: festive && !plain ? 'fur' : 'rib',
    pom: plain ? body : festive ? accent : accent2, star: '#FFE28A',
  };
}
