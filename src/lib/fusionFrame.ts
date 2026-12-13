import type { Skin } from '@/shared/hats/render';
import { crownScale, normalizeFit } from '@/shared/portrait';
import type { PortraitFit } from '@/shared/types';
import { drawPortrait, EXPORT_SIZE } from './portraitCanvas';
import { drawWornSkin } from './wornSkin';

/** Extra space is outside the chosen crop. The only image sent to the editor
 * is this local composition. A clipped hat needs its full silhouette as a cue. */
export function headroom(fit: PortraitFit, meta: Skin['meta']) {
  const scale = crownScale(fit, meta);
  const height = fit.w * (meta ? meta.ay / meta.bw : 1) * scale;
  const overhang = height * Math.cos(fit.tilt) + fit.w * 0.22 * Math.abs(Math.sin(fit.tilt)) - fit.y;
  return fit.mode === 'photo' && overhang > 0.025 ? Math.min(0.65, overhang + 0.065) : 0;
}

export function fusionFrame(avatar: CanvasImageSource, skin: Skin, raw: PortraitFit) {
  const pose = normalizeFit(raw), room = headroom(pose, skin.meta);
  const c = document.createElement('canvas');
  c.width = c.height = EXPORT_SIZE;
  const g = c.getContext('2d');
  if (!g) throw new Error('canvas unavailable');
  g.imageSmoothingQuality = 'high';
  const size = Math.round(EXPORT_SIZE / (1 + room));
  const top = EXPORT_SIZE - size, left = Math.floor(top / 2);
  drawPortrait(g, avatar, null, pose, left, top, size);
  g.translate(left + size * pose.x, top + size * pose.y);
  g.rotate(pose.tilt);
  drawWornSkin(g, avatar, skin, pose, pose.w * size, 420);
  return { c, extended: room > 0 };
}
