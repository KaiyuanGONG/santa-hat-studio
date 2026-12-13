import type { Anchor, PortraitFit } from './types';
import { defaultFit, expandedFit, gestureFit, lineFit, normalizeFit, photoBox, photoCrop } from './portrait';

const closeup: Anchor = { x: 0.45, y: 0.08, w: 0.94, tilt: Math.PI / 10, corner: false };
const regular: Anchor = { x: 0.49, y: 0.37, w: 0.61, tilt: -0.13, corner: false };

test.each(['patch', 'photo'] as const)('a brim drawn either way fits the same line and keeps the %s crop', mode => {
  const fit = { ...defaultFit(regular, mode), zoom: 1.7, dx: 0.05, dy: -0.1 };
  const a = { x: 0.31, y: 0.54 }, b = { x: 0.63, y: 0.48 };
  const drawn = lineFit(fit, a, b)!;
  expect(lineFit(fit, b, a)).toEqual(drawn);
  expect(drawn.mode).toBe(mode);
  expect(photoCrop(drawn)).toEqual(photoCrop(fit));
  expect(drawn.x).toBeCloseTo(0.47);
  expect(drawn.y).toBeCloseTo(0.51);
  expect(drawn.w).toBeCloseTo(Math.hypot(0.32, 0.06));
  expect(drawn.tilt).toBeCloseTo(Math.atan2(-0.06, 0.32));
});

test('a tap, a short stroke or an almost vertical stroke leaves the original pose untouched', () => {
  const fit = Object.freeze(defaultFit(regular)), a = { x: 0.2, y: 0.35 };
  for (const end of [a, { x: 0.23, y: 0.39 }, { x: 0.21, y: 0.87 }]) {
    expect(lineFit(fit, a, end)).toBeNull();
  }
  expect(lineFit(fit, a, { x: 0.3, y: 0.35 })?.w).toBe(0.15);
  expect(lineFit(fit, a, { x: 2, y: 0.35 })).toMatchObject({ x: 1, w: 1.55, tilt: 0 });
});

test('regular photos keep the full background and use the exact detected brim and head roll', () => {
  const fit = defaultFit(regular);
  expect(fit).toMatchObject({ mode: 'photo', zoom: 1, dx: 0, dy: 0, w: regular.w, tilt: regular.tilt });
  expect(fit.x).toBeCloseTo(regular.x);
  expect(fit.y).toBeCloseTo(regular.y);
  expect(photoCrop(fit)).toEqual({ x: 0, y: 0, side: 1 });
});

test('a cropped, tilted forehead gets a full-size hat in both styles', () => {
  const patch = defaultFit(closeup), full = defaultFit(closeup, 'photo');
  expect(patch.mode).toBe('patch');
  expect(patch.w).toBeGreaterThan(0.43);
  expect(patch.y).toBeGreaterThan(0.42);
  expect(full.w).toBeCloseTo(closeup.w);
  expect(full.y).toBeGreaterThan(0.15);
  for (const fit of [patch, full]) {
    const box = photoBox(fit.mode);
    const estimatedEyes = box.y + box.side * (closeup.y + 0.32 * closeup.w / 1.15);
    expect(fit.tilt).toBeCloseTo(closeup.tilt);
    expect(fit.y).toBeLessThan(estimatedEyes - fit.w * 0.12);
  }
});

test('undetected or very small heads still get a visible hat', () => {
  for (const corner of [false, true]) {
    const fit = defaultFit({ ...regular, corner, w: 0.1, x: 0.1 });
    expect(fit.w).toBeGreaterThanOrEqual(0.29);
    expect(fit.x).toBeGreaterThan(0);
    expect(fit.x).toBeLessThan(0.5);
  }
});

test.each(['photo', 'patch'] as const)('panning and zooming never exposes the backing in %s mode', mode => {
  for (const zoom of [0.5, 1, 1.27, 2, 4, 10]) {
    for (const offset of [-9, -0.75, 0, 0.12, 0.9, 10]) {
      const fit = normalizeFit({ ...defaultFit(closeup, mode), zoom, dx: offset, dy: -offset });
      const crop = photoCrop(fit);
      expect(fit.zoom).toBeGreaterThanOrEqual(1);
      expect(fit.zoom).toBeLessThanOrEqual(4);
      expect(crop.x).toBeGreaterThanOrEqual(-1e-10);
      expect(crop.y).toBeGreaterThanOrEqual(-1e-10);
      expect(crop.x + crop.side).toBeLessThanOrEqual(1 + 1e-10);
      expect(crop.y + crop.side).toBeLessThanOrEqual(1 + 1e-10);
    }
  }
});

test('AI expansion maps a hat into the inset and leaves the original fit alone', () => {
  for (const anchor of [closeup, { ...regular, w: 0.19 }]) {
    const expanded = expandedFit(anchor), original = defaultFit(anchor, 'photo');
    const before = (p: PortraitFit, y: number) => 0.5 + (y - 0.5) * p.zoom + p.dy;
    expect(expanded.mode).toBe('photo');
    expect(expanded.w).toBeCloseTo(original.w * 656 / 1024);
    expect(expanded.y).toBeCloseTo(1 - (1 - original.y) * 656 / 1024);
    expect(before(expanded, 1 - (1 - anchor.y) * 656 / 1024))
      .toBeCloseTo(1 - (1 - before(original, anchor.y)) * 656 / 1024);
    expect(normalizeFit(expanded)).toEqual(expanded);
  }
});

test('dragging changes only the selected layer and honours zoom bounds', () => {
  const fit = defaultFit(regular), from = [{ x: 0.1, y: 0.1 }], to = [{ x: 0.3, y: 0.7 }];
  const hat = gestureFit(fit, 'hat', from, to);
  expect(hat.x).toBeCloseTo(fit.x + 0.2);
  expect(hat.y).toBeCloseTo(fit.y + 0.6);
  expect(hat.dx).toEqual(0);
  expect(gestureFit(fit, 'photo', from, to)).toEqual(fit);
  const photo = gestureFit({ ...fit, zoom: 2 }, 'photo', from, to);
  expect(photo.dx).toBeCloseTo(0.2);
  expect(photo.dy).toBeCloseTo(0.5);
  expect(photo.x).toEqual(fit.x);
});

test('two fingers resize and turn around the midpoint, with no angle jump at ±π', () => {
  const fit = { ...defaultFit(regular), x: 0.5, y: 0.5, w: 0.4, tilt: 0 };
  const hat = gestureFit(fit, 'hat', [{ x: 0.4, y: 0.5 }, { x: 0.6, y: 0.5 }], [
    { x: 0.36, y: 0.36 }, { x: 0.64, y: 0.64 },
  ]);
  expect(hat.tilt).toBeCloseTo(Math.PI / 4);
  expect(hat.w).toBeCloseTo(0.792);
  expect(hat.x).toBeCloseTo(0.5);
  expect(hat.y).toBeCloseTo(0.5);
  const turn = gestureFit(fit, 'hat', [{ x: 0.9, y: 0.5 }, { x: 0.1, y: 0.51 }], [
    { x: 0.9, y: 0.5 }, { x: 0.1, y: 0.49 },
  ]);
  expect(turn.tilt).toBeCloseTo(0.025);
});
