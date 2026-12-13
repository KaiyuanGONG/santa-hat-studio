import type { Anchor, PortraitFit } from './types';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** All coordinates, including pan, are measured in output-square sides. */
export function photoBox(mode: PortraitFit['mode']) {
  return mode === 'patch' ? { x: 0.21, y: 0.38, side: 0.58 } : { x: 0, y: 0, side: 1 };
}

/** The photograph must always cover its window, including after zooming back out. */
export function normalizeFit(fit: PortraitFit): PortraitFit {
  const zoom = clamp(fit.zoom, 1, 4), limit = photoBox(fit.mode).side * (zoom - 1) / 2;
  return {
    mode: fit.mode,
    x: clamp(fit.x, 0, 1), y: clamp(fit.y, 0, 1),
    w: clamp(fit.w, 0.15, 1.55), tilt: clamp(fit.tilt, -1.3, 1.3),
    zoom, dx: clamp(fit.dx, -limit, limit), dy: clamp(fit.dy, -limit, limit),
  };
}

/** Crop in source-square units. Cropping at the source avoids a large offscreen bitmap on zoom. */
export function photoCrop(fit: PortraitFit) {
  const { side } = photoBox(fit.mode);
  const crop = 1 / fit.zoom, inset = (1 - crop) / 2;
  return { x: inset - fit.dx * crop / side, y: inset - fit.dy * crop / side, side: crop };
}

/**
 * The detector's anchor is already above the eyes by 32% of the head span. Keep that
 * alignment and the measured brim width even if that means cropping the pompom.
 * With very little forehead left, put the original inside a stitched medallion.
 */
export function defaultFit(anchor: Anchor, mode: PortraitFit['mode'] =
  !anchor.corner && anchor.y < Math.min(0.28, anchor.w * 0.4) ? 'patch' : 'photo'): PortraitFit {
  const { x, y, side } = photoBox(mode);
  const base = { mode, zoom: 1, dx: 0, dy: 0, tilt: anchor.tilt };
  if (anchor.corner) {
    // No reliable face: decorate the edge rather than guessing where the eyes are.
    return { ...base, x: x + side * 0.29, y: y + side * 0.29, w: side * 0.46, tilt: -0.26 };
  }
  const patch = mode === 'patch';
  const zoom = clamp((patch ? 0.46 : 0.37) / (side * anchor.w), 1, 2.4);
  const scale = side * zoom;
  const dx = (0.5 - anchor.x) * scale, dy = (patch ? 0.27 : 0.39) * side - side / 2 - (anchor.y - 0.5) * scale;
  const p = normalizeFit({ ...base, x: 0, y: 0, w: anchor.w * scale, zoom, dx, dy });
  // A detector result clipped at y=.08 can leave just the very edge of the brim.
  // Lower it slightly within the forehead, still well above the estimated eye line.
  const forehead = Math.max(0, Math.min((patch ? 0.16 : 0.17) - anchor.y, anchor.w * 0.09));
  return normalizeFit({
    ...p, x: x + side / 2 + (anchor.x - 0.5) * scale + p.dx,
    y: y + side / 2 + (anchor.y + forehead - 0.5) * scale + p.dy,
    w: clamp(p.w, patch ? 0.31 : 0.29, patch ? 0.47 : 1.15),
  });
}

/** The original square is 656 px across, centred along the bottom of the 1024 px AI canvas. */
export function expandedFit(anchor: Anchor): PortraitFit {
  const ratio = 656 / 1024;
  const original = defaultFit(anchor, 'photo');
  return {
    ...original, x: 0.5 + (original.x - 0.5) * ratio, y: 1 - (1 - original.y) * ratio,
    w: original.w * ratio, zoom: original.zoom,
    dx: original.dx * ratio, dy: original.dy * ratio - (original.zoom - 1) * (1 - ratio) / 2,
  };
}

export type Layer = 'hat' | 'photo';
export type Point = { x: number; y: number };

/** Brim endpoints are in the output square, even inside a round knit frame.
 * Reading left to right keeps the hat upright whichever hand drew the line. */
export function lineFit(fit: PortraitFit, start: Point, end: Point): PortraitFit | null {
  const [a, b] = start.x <= end.x ? [start, end] : [end, start];
  const dx = b.x - a.x, dy = b.y - a.y, w = Math.hypot(dx, dy);
  if (w < 0.08 || dx < 0.038) return null;
  return normalizeFit({ ...fit, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w, tilt: Math.atan2(dy, dx) });
}

/** A single pointer translates. A pair scales and rotates about the fingers' midpoint. */
export function gestureFit(fit: PortraitFit, layer: Layer, from: Point[], to: Point[]): PortraitFit {
  const [a, b] = from, [c, d] = to;
  if (!a || !c) return fit;
  const px = b ? (a.x + b.x) / 2 : a.x, py = b ? (a.y + b.y) / 2 : a.y;
  const qx = d ? (c.x + d.x) / 2 : c.x, qy = d ? (c.y + d.y) / 2 : c.y;
  const distance = b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  let scale = 1, angle = 0;
  if (b && d && distance > 0.02) {
    scale = Math.hypot(d.x - c.x, d.y - c.y) / distance;
    const turn = Math.atan2(d.y - c.y, d.x - c.x) - Math.atan2(b.y - a.y, b.x - a.x);
    angle = Math.atan2(Math.sin(turn), Math.cos(turn));
  }
  if (layer === 'photo') {
    const zoom = clamp(fit.zoom * scale, 1, 4), box = photoBox(fit.mode);
    const cx = box.x + box.side / 2, cy = box.y + box.side / 2;
    return normalizeFit({ ...fit, zoom,
      dx: qx - cx + (cx + fit.dx - px) * zoom / fit.zoom,
      dy: qy - cy + (cy + fit.dy - py) * zoom / fit.zoom,
    });
  }
  const w = clamp(fit.w * scale, 0.15, 1.55), tilt = clamp(fit.tilt + angle, -1.3, 1.3);
  const cos = Math.cos(tilt - fit.tilt), sin = Math.sin(tilt - fit.tilt);
  return normalizeFit({ ...fit, w, tilt,
    x: qx + ((fit.x - px) * cos - (fit.y - py) * sin) * w / fit.w,
    y: qy + ((fit.x - px) * sin + (fit.y - py) * cos) * w / fit.w,
  });
}

/** A knitted crown gives a little at the top. Keep the brim on the user's line,
 * preserve its width and allow natural cropping before squashing a close-up. */
export function crownScale(fit: PortraitFit, meta: { ay: number; bw: number } | null): number {
  if (!meta || meta.ay <= 0 || meta.bw <= 0) return 1;
  const clearance = 0.024 + Math.abs(Math.sin(fit.tilt)) * fit.w * 0.14;
  return clamp((fit.y - clearance) * meta.bw / (fit.w * meta.ay), 0.74, 1);
}
