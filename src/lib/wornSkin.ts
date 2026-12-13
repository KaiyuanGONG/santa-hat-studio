import { drawSkin, type Skin } from '@/shared/hats/render';
import { crownScale } from '@/shared/portrait';
import type { PortraitFit } from '@/shared/types';

type Tint = { dim: number; glow: string };
const lights = new WeakMap<CanvasImageSource, Tint>();
const wool = new WeakMap<CanvasImageSource, WeakMap<CanvasImageSource, HTMLCanvasElement>>();

/** Read ambient colour once, never during the animation loop or a pinch. */
function ambient(source: CanvasImageSource): Tint {
  const prior = lights.get(source);
  if (prior) return prior;
  const c = document.createElement('canvas');
  c.width = c.height = 12;
  let dim = 0, glow = 'transparent';
  try {
    const g = c.getContext('2d', { willReadFrequently: true });
    if (g) {
      g.drawImage(source, 0, 0, 12, 12);
      const data = g.getImageData(0, 0, 12, 12).data;
      let r = 0, green = 0, b = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i]; green += data[i + 1]; b += data[i + 2];
      }
      r /= 144; green /= 144; b /= 144;
      dim = Math.max(0, (172 - (r * .26 + green * .61 + b * .13)) / 800);
      glow = 'rgba(' + [r, green, b].map(Math.round).join(',') + ',0.10)';
    }
  } catch { /* An unreadable image still gets the contact shadow. */ }
  const tone = { dim, glow };
  lights.set(source, tone);
  return tone;
}

function tinted(avatar: CanvasImageSource, img: CanvasImageSource): CanvasImageSource {
  let matches = wool.get(avatar);
  if (!matches) { matches = new WeakMap(); wool.set(avatar, matches); }
  const cached = matches.get(img);
  if (cached) return cached;
  const w = 'naturalWidth' in img ? img.naturalWidth : 'width' in img ? Number(img.width) : 0;
  const h = 'naturalHeight' in img ? img.naturalHeight : 'height' in img ? Number(img.height) : 0;
  if (!w || !h) return img;
  const canvas = document.createElement('canvas'), k = Math.min(1, 1024 / Math.max(w, h));
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  const g = canvas.getContext('2d');
  if (!g) return img;
  const { dim, glow } = ambient(avatar);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = glow;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = 'rgba(24,16,24,' + dim + ')';
  g.fillRect(0, 0, canvas.width, canvas.height);
  matches.set(img, canvas);
  return canvas;
}

/** Local-only ambient light and the soft shadow cast by the cuff. The caller
 * has already translated and rotated to the brim, including any bob or sway. */
export function drawWornSkin(g: CanvasRenderingContext2D, avatar: CanvasImageSource, skin: Skin,
  pose: PortraitFit, width: number, reference = width) {
  g.save();
  g.scale(1, crownScale(pose, skin.meta));
  const transform = g.getTransform?.();
  const size = width * (transform ? Math.hypot(transform.a, transform.b) : 1);
  g.shadowColor = 'rgba(25,13,16,.36)';
  g.shadowBlur = size * .032;
  g.shadowOffsetY = size * .022;
  const look = skin.img ? { ...skin, img: tinted(avatar, skin.img) } : skin;
  drawSkin(g, look, 0, 0, reference, 0, width / reference);
  g.restore();
}
