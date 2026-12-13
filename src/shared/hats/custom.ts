import { shade } from '../color';
import type { HatSpec } from '../types';
import { knitStyle, type NewShape } from './kit';

export const SHAPES = ['pointy', 'beanie', 'fisherman', 'beret', 'earflap'] as const satisfies readonly NewShape[];
export const YARNS = { berry: '#B32640', pine: '#146152', cream: '#F1DFBD', lake: '#385A99', plum: '#815481', cocoa: '#784936' };
export type Yarn = keyof typeof YARNS;
export type CustomDesign = { shape?: NewShape; yarn?: Yarn };

/** The local swatch and the server request use the same style constraints.
 * Omitted options keep the original random choices and the existing cache. */
export function customDesign(spec: HatSpec, { shape, yarn }: CustomDesign): HatSpec {
  if (!shape && !yarn) return spec;
  const cut = shape && shape !== spec.shape ? knitStyle(spec.seed, shape, spec.pattern === 'plain' ? 'plain' : undefined) : spec;
  const plain = cut.pattern === 'plain', festive = cut.shape === 'pointy';
  const body = yarn ? YARNS[yarn] : spec.body;
  const accent = yarn === 'cream' ? '#9E3544' : '#FFF3D6';
  return { ...spec, ...cut, body,
    accent, accent2: '#DEAB55', pom: plain ? body : accent,
    brim: plain ? body : festive ? '#FFFAE9' : shade(body, -0.2),
    brimStyle: festive && !plain ? 'fur' : 'rib' };
}
