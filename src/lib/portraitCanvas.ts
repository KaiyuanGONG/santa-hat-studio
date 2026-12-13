import { drawWornSkin } from './wornSkin';
import type { Skin } from '@/shared/hats/render';
import { normalizeFit, photoBox, photoCrop } from '@/shared/portrait';
import { derive } from '@/shared/palette';
import { createFabric } from '@/sweater/fabric';
import { rrect } from '@/sweater/gift';
import type { PortraitFit } from '@/shared/types';

export const EXPORT_SIZE = 1024;

/** Make the knitted backdrop once. The stage can redraw it at 60 fps without repainting the stitches. */
let frame: HTMLCanvasElement | undefined;
export function patchFrame(): HTMLCanvasElement {
  if (frame) return frame;
  const c = document.createElement('canvas');
  c.width = c.height = EXPORT_SIZE;
  const g = c.getContext('2d');
  if (!g) throw new Error('frame unavailable');
  const grid = { sw: 20, sh: 17, rows: 62, cols: 53, n0: 0, n1: 0 };
  const cells = Uint8Array.from({ length: grid.cols * grid.rows }, (_, i) => (i * 197 % 101) < 33 ? 1 : 0);
  const fabric = createFabric({
    width: EXPORT_SIZE, height: EXPORT_SIZE, grid, cells, dpr: 1,
    palette: { ...derive('#156e66', '#e3b057'), bg: '#1d766c' },
  });
  try {
    fabric.setKnitted(fabric.total);
    fabric.draw(g, { time: 0, bulge: null });
  } finally { fabric.release(); }

  g.scale(EXPORT_SIZE / 100, EXPORT_SIZE / 100);
  g.strokeStyle = '#fff2cd90';
  g.lineWidth = 0.35;
  g.setLineDash([1.8, 1.4]);
  rrect(g, 2, 2, 96, 96, 3);
  g.stroke();
  g.setLineDash([]);
  g.strokeStyle = g.fillStyle = '#fff2cdde';
  g.lineWidth = 1.05;
  for (const [x, y, scale] of [[15, 14, 0.8], [85, 32, 1], [14, 75, 0.7], [82, 91, 0.55]]) {
    g.save();
    g.translate(x, y); g.scale(scale, scale);
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      g.moveTo(0, 0); g.lineTo(0, -5);
      g.moveTo(-2, -4); g.lineTo(0, -2); g.lineTo(2, -4);
      g.rotate(Math.PI / 4);
    }
    g.stroke();
    g.restore();
  }
  for (const [x, y, r] of [[7, 21, 0.65], [27, 13, 1], [94, 26, 1], [88, 56, 0.65], [79, 9, 0.9],
    [91, 84, 1], [26, 91, 0.9], [6, 61, 1], [16, 42, 0.8], [12, 87, 0.6]]) {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  frame = c;
  return c;
}

/** Works with the stage's square canvas, the decoded avatar and non-square local pictures. */
export function square(im: CanvasImageSource): [number, number, number] {
  const { width, height } = 'naturalWidth' in im ? { width: im.naturalWidth, height: im.naturalHeight }
    : 'videoWidth' in im ? { width: im.videoWidth, height: im.videoHeight }
    : 'displayWidth' in im ? { width: im.displayWidth, height: im.displayHeight }
    : { width: Number(im.width), height: Number(im.height) };
  const side = Math.min(width, height);
  return [(width - side) / 2, (height - side) / 2, side];
}

/** One composition for the stage, fitting room, share card, gift receipt and downloaded PNG. */
export function drawPortrait(
  g: CanvasRenderingContext2D, avatar: CanvasImageSource, skin: Skin | null,
  fit: PortraitFit, x: number, y: number, side: number, radius = 0,
): void {
  const p = normalizeFit(fit), box = photoBox(p.mode), crop = photoCrop(p);
  const [sx, sy, sd] = square(avatar);
  const left = box.x * side, top = box.y * side, diameter = box.side * side, cy = top + diameter / 2;
  g.save();
  g.translate(x, y);
  rrect(g, 0, 0, side, side, radius); g.clip();
  g.fillStyle = '#fff5db';
  g.fillRect(0, 0, side, side);
  if (p.mode === 'patch') {
    g.drawImage(patchFrame(), 0, 0, side, side);
    g.beginPath(); g.arc(side / 2, cy, diameter / 2 + side * 0.013, 0, Math.PI * 2); g.fill();
  }
  g.save();
  if (p.mode === 'patch') {
    g.beginPath(); g.arc(side / 2, cy, diameter / 2, 0, Math.PI * 2); g.clip();
  }
  g.drawImage(avatar, sx + crop.x * sd, sy + crop.y * sd, crop.side * sd, crop.side * sd, left, top, diameter, diameter);
  if (p.mode === 'patch') {
    g.strokeStyle = '#fff4d8';
    g.lineWidth = side * 0.0025;
    g.setLineDash([side * 0.009, side * 0.006]);
    g.beginPath(); g.arc(side / 2, cy, diameter / 2 - side * 0.011, 0, Math.PI * 2); g.stroke();
  }
  g.restore();
  if (skin) {
    g.translate(p.x * side, p.y * side);
    g.rotate(p.tilt);
    drawWornSkin(g, avatar, skin, p, p.w * side, Math.min(side, 420));
  }
  g.restore();
}
