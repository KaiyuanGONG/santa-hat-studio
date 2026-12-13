import { flingVelocity, launch, stepFlight } from './fling';

test('fling velocity tolerates a lag before lifting but not a pause', () => {
  const trail = [0, 12, 24, 36, 48].map((t, i) => ({ x: 100, y: 600 - i * 34, t }));
  expect(flingVelocity(trail, { t: 100 }).vy).toBeLessThan(-1500);
  expect(flingVelocity(trail, { t: 48 + 181 })).toEqual({ vx: 0, vy: 0 });
});
test('any upward flick reaches the head; a nudge does not launch', () => {
  expect(launch({ vx: 0, vy: -100 }, { x: 0, y: 700 }, { y: 350 })).toBeNull();
  const v = launch({ vx: 0, vy: -400 }, { x: 0, y: 700 }, { y: 350 })!;
  expect(v.vy).toBeLessThanOrEqual(-Math.sqrt(2 * 2500 * (700 - 260)) + 1);
});
test('flight lands when aligned and misses when far off', () => {
  const fly = (x: number) => { const s = { x, y: 700, vx: 0, vy: -1600, rot: 0, vr: 0 }; for (let i = 0; i < 600; i++) { const r = stepFlight(s, { x: 195, y: 350, w: 100 }, 1 / 120, 0, { w: 390, h: 844 }); if (r !== 'flying') return r; } return 'flying'; };
  expect(fly(195)).toBe('landed'); expect(fly(40)).toBe('missed');
});
