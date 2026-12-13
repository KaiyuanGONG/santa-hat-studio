export const GRAVITY = 2500;
export const MIN_FLING_SPEED = 260;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface FlightState { x: number; y: number; vx: number; vy: number; rot: number; vr: number }

/** Finger velocity (px/s) from the last ~110 ms of pointer samples; zero if the finger paused > 180 ms before release. */
export function flingVelocity(trail: { x: number; y: number; t: number }[], release: { t: number }): { vx: number; vy: number } {
  const last = trail[trail.length - 1];
  if (!last || release.t - last.t > 180) return { vx: 0, vy: 0 };
  let a = trail[0];
  for (const q of trail) {
    if (last.t - q.t <= 110) { a = q; break; }
  }
  if (a === last && trail.length > 1) a = trail[trail.length - 2];
  const dt = Math.max(16, last.t - a.t) / 1000;
  return { vx: (last.x - a.x) / dt, vy: (last.y - a.y) / dt };
}

/** Turn a release velocity into a launch velocity, or null for a nudge. An upward flick is boosted to clear the head. */
export function launch(v: { vx: number; vy: number }, from: { x: number; y: number }, target: { y: number }): { vx: number; vy: number } | null {
  if (Math.hypot(v.vx, v.vy) < MIN_FLING_SPEED) return null;
  const vx = clamp(v.vx, -1500, 1500) * 0.85;
  const top = Math.sqrt(2 * GRAVITY * Math.max(120, from.y - 70));
  const need = Math.min(top, Math.sqrt(2 * GRAVITY * Math.max(60, from.y - (target.y - 90))));
  const vy = v.vy < -120 ? -clamp(Math.abs(v.vy), need, top) : clamp(v.vy, -100, 900);
  return { vx, vy };
}

/** Advance a flying hat by dt seconds (mutates s). `assist` (0..1.5) widens the magnet and the landing window after misses. */
export function stepFlight(
  s: FlightState,
  target: { x: number; y: number; w: number },
  dt: number,
  assist: number,
  bounds: { w: number; h: number },
): 'flying' | 'landed' | 'missed' {
  const py = s.y;
  s.vy += GRAVITY * dt;
  if (s.vy > 0 && Math.abs(s.x - target.x) < target.w * (1.1 + assist) && s.y < target.y + 30) {
    s.vx += (target.x - s.x) * (10 + assist * 16) * dt - s.vx * 2.5 * dt;
  }
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.rot += s.vr * dt;
  if (s.vy > 0) s.vr += (-s.rot * 30 - s.vr * 5) * dt;
  if (s.vy > 0 && py <= target.y && s.y >= target.y && Math.abs(s.x - target.x) < target.w * (0.46 + assist * 0.25)) return 'landed';
  if (s.y > bounds.h + 140 || s.x < -200 || s.x > bounds.w + 200) return 'missed';
  return 'flying';
}
