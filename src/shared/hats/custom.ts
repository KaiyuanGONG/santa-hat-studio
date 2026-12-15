import { shade } from '../color';
import type { HatSpec } from '../types';
import { isKnitIdea } from './ideas';
import { knitStyle, type NewShape } from './kit';

export const SHAPES = ['pointy', 'beanie', 'fisherman', 'beret', 'earflap'] as const satisfies readonly NewShape[];
export const YARNS = { berry: '#B32640', pine: '#146152', cream: '#F1DFBD', lake: '#385A99', plum: '#815481', cocoa: '#784936' };
export type Yarn = keyof typeof YARNS;
export type CustomDesign = { shape?: NewShape; yarn?: Yarn };

/** Keep the original design unless the wearer chooses a cut or colour. */
export function customDesign(spec: HatSpec, { shape, yarn }: CustomDesign): HatSpec {
  if (!shape && !yarn) return spec;
  // Switching the cut of a featured idea must not reroll its motif into plain wool.
  const featured = isKnitIdea(spec.id);
  let cut: Pick<HatSpec, 'shape' | 'pattern' | 'topper'> = spec;
  if (shape && shape !== spec.shape) {
    cut = featured
      ? { shape, pattern: spec.pattern, topper: shape === 'pointy' || shape === 'beanie' ? 'pom' : 'none' }
      : knitStyle(spec.seed, shape, spec.pattern === 'plain' ? 'plain' : undefined);
  }
  if (featured && !yarn) return { ...spec, ...cut, brimStyle: cut.shape === 'pointy' ? 'fur' : 'rib' };
  const plain = cut.pattern === 'plain', festive = cut.shape === 'pointy';
  const body = yarn ? YARNS[yarn] : spec.body;
  const accent = yarn === 'cream' ? '#9E3544' : '#FFF3D6';
  return { ...spec, ...cut, body,
    accent, accent2: '#DEAB55', pom: plain ? body : accent,
    brim: plain ? body : festive ? '#FFFAE9' : shade(body, -0.2),
    brimStyle: festive && !plain ? 'fur' : 'rib' };
}
