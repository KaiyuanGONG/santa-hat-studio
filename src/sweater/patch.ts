// The avatar patch as the page draws it (cream frame, stitched edge, snow on the top corners), shared by the stage and
// the share card so the card always looks like the page. Canvas 2D only.
import { rrect } from './gift';

/** The patch side its frame's pixel sizes are tuned for: the stage's patch on a 390×844 phone. */
export const PATCH_UNIT_SIDE = 210;
/** Snow on the patch's top edge: [position along the side, radius in px at PATCH_UNIT_SIDE]. */
const SNOW_CAPS: [number, number][] = [[0.1, 9], [0.19, 12], [0.29, 8], [0.73, 8], [0.83, 12], [0.92, 9]];

/** The avatar's corner radius inside a patch of side `s` (clip the avatar to rrect(x, y, s, s, patchRadius(s))). */
export const patchRadius = (s: number): number => s * 0.2;
/** How far the frame reaches beyond the avatar square, in px at scale `k`. */
export const patchEdge = (k = 1): number => 11 * k;
/** How far the snow reaches above the avatar square, in px at scale `k`. */
export const patchSnow = (k = 1): number => 24 * k;

/**
 * The frame around an avatar square at (x, y), side `s`: the cream backing with its drop shadow, the stitched edge
 * and the snow. It never covers the square itself, so the avatar can be drawn before or after it. `k` scales every
 * pixel size (1 on the page); `shadowK` scales the shadow, which the canvas transform does not (device px per unit).
 */
export function drawPatchFrame(g: CanvasRenderingContext2D, x: number, y: number, s: number, colours: { cream: string; xmas: string }, k = 1, shadowK = k): void {
  const r = patchRadius(s), e = patchEdge(k);
  g.shadowColor = 'rgba(0,0,0,.38)'; g.shadowBlur = 18 * shadowK; g.shadowOffsetY = 8 * shadowK; g.fillStyle = colours.cream; rrect(g, x - e, y - e, s + 2 * e, s + 2 * e, r + 9 * k); g.fill(); g.shadowColor = 'transparent';
  g.strokeStyle = colours.xmas; g.lineWidth = 2 * k; g.setLineDash([7 * k, 6 * k]); rrect(g, x - 5.5 * k, y - 5.5 * k, s + 11 * k, s + 11 * k, r + 4 * k); g.stroke(); g.setLineDash([]);
  for (const [fx, rr] of SNOW_CAPS) {
    g.fillStyle = '#dbe8f0'; g.beginPath(); g.arc(x + s * fx, y - 10.5 * k, rr * k, Math.PI, 0); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x + s * fx, y - 12 * k, rr * k, Math.PI, 0); g.fill();
  }
}
