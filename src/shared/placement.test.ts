import { anchorFromAnalysis, stackSlots } from './placement';

test('anchor from a head', () => {
  const a = anchorFromAnalysis({ hasHead: true, eyeLineY: 0.58, headLeftX: 0.22, headRightX: 0.78, tiltDeg: 0 });
  expect(a.corner).toBe(false); expect(a.x).toBeCloseTo(0.5); expect(a.w).toBeCloseTo(0.644, 3); expect(a.y).toBeCloseTo(0.4008, 3);
});
test('anchor without a head, and clamps', () => {
  expect(anchorFromAnalysis({ hasHead: false, eyeLineY: 0, headLeftX: 0, headRightX: 0, tiltDeg: 0 })).toEqual({ x: 0.17, y: 0.11, w: 0.5, tilt: -0.42, corner: true });
  expect(anchorFromAnalysis({ hasHead: true, eyeLineY: 0.2, headLeftX: 0.1, headRightX: 0.9, tiltDeg: 90 })).toMatchObject({ y: 0.08, tilt: 0.5 });
  expect(anchorFromAnalysis({ hasHead: true, eyeLineY: 0.5, headLeftX: 0.6, headRightX: 0.4, tiltDeg: 0 }).corner).toBe(true);   // nonsense edges
});
test('stack shrinks to fit', () => {
  const roomy = stackSlots({ base: { x: 100, y: 400, w: 100, tilt: 0 }, count: 3, avail: 1000 });
  expect(roomy.map(s => Math.round(s.w))).toEqual([100, 93, 86]); expect(roomy[1].y).toBeCloseTo(350);
  const tight = stackSlots({ base: { x: 100, y: 400, w: 100, tilt: 0 }, count: 3, avail: 109.047 });   // total is 42 + 50 + 46.5 + 43.245 = 181.745 → k = 0.6
  expect(tight.map(s => Math.round(s.w))).toEqual([60, 56, 52]);
});
