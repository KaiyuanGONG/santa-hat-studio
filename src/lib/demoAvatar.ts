import { normalizeFit } from '@/shared/portrait';
import type { Anchor, PortraitFit, PublicHat, Starter } from '@/shared/types';

import type { LocalAnchor } from './recommend';

// These examples have hand-fitted brims. Private uploads
// start in full photo mode and never inherit the example's face coordinates.
export const UNANALYSED: Anchor = { x: 0.5, y: 0.39, w: 0.37, tilt: 0, corner: false };
const photo = (x: number, y: number, w: number, tilt: number): PortraitFit =>
  ({ mode: 'photo', x, y, w, tilt, zoom: 1, dx: 0, dy: 0 });
export const examples = [
  { id: 'girl', style: 'classic', fit: photo(0.482, 0.418, 0.338, -0.158) },
  { id: 'tabby', style: 'melon', fit: photo(0.523, 0.503, 0.412, -0.046) },
  { id: 'studio', style: 'classic', fit: photo(0.496, 0.449, 0.526, -0.045) },
  { id: 'anime', style: 'night', fit: photo(0.515, 0.435, 0.588, -0.327) },
  { id: 'lake', style: 'deer', fit: photo(0.497, 0.544, 0.19, -0.016) },
] as const;
export type Example = (typeof examples)[number];

/** Keep the tabby's flaps outside both eyes and leave the full crown in frame
 * on the illustrated close-up. Custom photos never inherit sample positions. */
export function exampleFit(sample: Example, style?: Starter): PortraitFit {
  if (sample.id === 'studio') {
    if (style === 'berry') return photo(0.472, 0.428, 0.457, -0.07);
    if (style === 'flap') return photo(0.496, 0.421, 0.545, -0.042);
  }
  if (sample.id === 'tabby') {
    if (style === 'flap') return photo(0.529, 0.492, 0.65, -0.024);
    if (style === 'berry') return photo(0.484, 0.492, 0.53, -0.06);
    if (style === 'cat') return photo(0.522, 0.497, 0.672, -0.04);
  }
  if (sample.id === 'anime') {
    if (style === 'flap') return photo(0.526, 0.418, 0.535, -0.305);
    if (style === 'berry') return photo(0.492, 0.411, 0.534, -0.302);
    return photo(0.518, 0.44, 0.535, -0.302);
  }
  if (sample.id === 'girl' && style === 'flap') return photo(0.485, 0.404, 0.365, -0.126);
  if (sample.id === 'girl' && style === 'berry') return photo(0.473, 0.409, 0.322, -0.155);
  return sample.fit;
}

export function cutFor(hat: PublicHat | null, style: Starter): Starter {
  if (!hat) return style;
  switch (hat.spec.shape) {
    case 'earflap': return 'flap';
    case 'beret': return 'berry';
    default: return hat.spec.topper === 'cat' ? 'cat' : 'classic';
  }
}

/** A cat's earflaps should fall on the cheeks, outside the eyes. Adapt the
 * automatic recommendation to the cut without losing an explicit user edit. */
export function localFit(head: LocalAnchor, style: Starter): PortraitFit {
  let { x, y, w } = head;
  if (head.cat) {
    if (style === 'flap' || style === 'cat') { w *= style === 'cat' ? 1.61 : 1.5; y -= .005; }
    if (style === 'berry') { x -= w * .08; w *= 1.21; }
  } else if (style === 'flap') {
    y -= w * .035;
    w *= 1.075;
  }
  return normalizeFit(photo(x, y, w, head.tilt));
}

/** Carry only the user's edits across a sample change. */
export function transferFit(fit: PortraitFit, from: PortraitFit, to: PortraitFit): PortraitFit {
  if (fit.mode !== 'photo') return fit;
  return normalizeFit({ ...fit, x: fit.x + to.x - from.x, y: fit.y + to.y - from.y,
    tilt: fit.tilt + to.tilt - from.tilt, w: fit.w * to.w / from.w });
}
