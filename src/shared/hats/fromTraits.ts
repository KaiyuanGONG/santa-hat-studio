import type { HatPattern, HatSpec, HatTopper, Palette } from '@/shared/types';
import { knitStyle, shapeHint, type NewShape } from './kit';

interface Rule { re: RegExp; shape?: NewShape; pattern?: HatPattern; topper?: HatTopper }
const RULES: Rule[] = [
  { re: /狗|犬|dog|puppy|shiba|corgi/i, shape: 'earflap', topper: 'dog' },
  { re: /猫|\bcats?\b|kitten/i, shape: 'beanie', topper: 'cat' },
  { re: /鹿|deer|antler/i, shape: 'earflap', pattern: 'fair', topper: 'antler' },
  { re: /星|月|star|moon|night/i, shape: 'beanie', pattern: 'stars' },
  { re: /心形|爱心|heart|love/i, shape: 'beret', pattern: 'hearts' },
  { re: /西瓜|watermelon/i, shape: 'beanie', pattern: 'melon' },
  { re: /条纹|stripe|tabby|zebra|tiger/i, pattern: 'stripes' },
];

/** A recognizable motif can drive the cut. For other photos the image seed picks it. */
export function hatFromTraits(traits: string, palette: Palette, seed: number): HatSpec {
  const rule = RULES.find(r => r.re.test(traits));
  const style = knitStyle(seed, shapeHint(traits) ?? rule?.shape, rule?.pattern);
  const topper = rule?.shape === style.shape && rule.topper ? rule.topper : style.topper;
  const festive = style.shape === 'pointy';
  const body = style.shape === 'fisherman' ? palette.bg : palette.accent;
  return {
    id: 't' + seed, name: '你的头像帽', from: '你的头像', ...style, topper, body,
    brim: style.pattern === 'plain' ? body : style.shape === 'beret' ? palette.accentDeep : palette.cream,
    brimStyle: festive ? 'fur' : 'rib',
    accent: style.shape === 'fisherman' ? palette.cream : palette.bgDeep, accent2: palette.ink,
    pom: festive ? palette.cream : palette.bgLift, star: palette.cream, ear: palette.accentDeep, earIn: palette.cream, seed: seed + 1,
  };
}
