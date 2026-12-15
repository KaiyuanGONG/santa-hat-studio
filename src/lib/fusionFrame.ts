import { drawSkin, hatGeometry, type Skin } from '@/shared/hats/render';
import { FUSION_HAT_INSET, FUSION_HAT_SIZE, type FusionGuide } from '@/shared/fusion';
import { crownScale, normalizeFit } from '@/shared/portrait';
import type { PortraitFit } from '@/shared/types';
import { drawPortrait, EXPORT_SIZE } from './portraitCanvas';

/** For the confirmation hint only. The model, not the canvas, handles close crops. */
export function headroom(fit: PortraitFit, meta: Skin['meta']) {
  const scale = crownScale(fit, meta);
  const height = fit.w * (meta ? meta.ay / meta.bw : 1) * scale;
  const overhang = height * Math.cos(fit.tilt) + fit.w * 0.22 * Math.abs(Math.sin(fit.tilt)) - fit.y;
  return fit.mode === 'photo' && overhang > 0.025 ? Math.min(0.65, overhang + 0.065) : 0;
}

function square(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) throw new Error('canvas unavailable');
  g.imageSmoothingQuality = 'high';
  return g;
}

/** Never send the uncropped source file. The editor sees exactly the user's
 * square crop and a separate, unshaded hat, so it can recover hidden features. */
export function fusionFrame(avatar: CanvasImageSource, skin: Skin, raw: PortraitFit) {
  const pose = normalizeFit(raw);
  const base = square(EXPORT_SIZE);
  drawPortrait(base, avatar, null, pose, 0, 0, EXPORT_SIZE);
  const hat = square(FUSION_HAT_SIZE);
  const side = FUSION_HAT_SIZE - 2 * FUSION_HAT_INSET;
  if (skin.img && skin.meta) {
    const { w, h } = skin.meta;
    const k = side / Math.max(w, h);
    hat.drawImage(skin.img, (FUSION_HAT_SIZE - w * k) / 2, (FUSION_HAT_SIZE - h * k) / 2, w * k, h * k);
  } else {
    const { w, h, ax, ay } = hatGeometry(skin.spec, side);
    const k = side / Math.max(side * 1.24, h);
    drawSkin(hat, skin, FUSION_HAT_SIZE / 2 + (ax - w / 2) * k, FUSION_HAT_SIZE / 2 + (ay - h / 2) * k, side, 0, k);
  }
  const { x, y, w, tilt } = pose;
  const guide: FusionGuide = { x, y, w, tilt };
  return { c: base.canvas, hat: hat.canvas, guide, extended: headroom(pose, skin.meta) > 0 };
}
