const TAU = Math.PI * 2;

/** x, y in 0..1 of the canvas; z 0 = far layer (behind the patch), 1 = larger, faster flakes. */
export interface Flake { x: number; y: number; z: 0 | 1; r: number; v: number; p: number }

export function createFlakes(n = 54): Flake[] {
  const out: Flake[] = [];
  for (let i = 0; i < n; i++) out.push({ x: Math.random(), y: Math.random(), z: Math.random() < 0.55 ? 0 : 1, r: 1.4 + Math.random() * 2.6, v: 0.025 + Math.random() * 0.035, p: Math.random() * TAU });
  return out;
}

export function stepSnow(flakes: Flake[], dt: number): void {
  for (const f of flakes) { f.y += f.v * dt * (f.z ? 1.5 : 1); if (f.y > 1) { f.y = 0; f.x = Math.random(); } }
}

/** `t` drives the sideways drift; pass a constant to hold the flakes still. */
export function drawSnow(g: CanvasRenderingContext2D, flakes: Flake[], z: 0 | 1, w: number, h: number, t: number): void {
  g.fillStyle = z ? 'rgba(255,255,255,.92)' : 'rgba(255,255,255,.5)';
  for (const f of flakes) {
    if (f.z !== z) continue;
    const x = ((f.x + Math.sin(t * 0.7 + f.p) * 0.025 + 1) % 1) * w, y = (f.y % 1) * (h + 20) - 10;
    g.beginPath(); g.arc(x, y, f.r * (z ? 1.15 : 0.75), 0, TAU); g.fill();
  }
}
