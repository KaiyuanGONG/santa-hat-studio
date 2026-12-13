import { mix } from '@/shared/color';

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const BULBS = ['#FF5A5F', '#FFD23F', '#3DDC97', '#5BC0FF', '#FF8FD8'];
/** Notes (Hz) the bulbs play from left to right, wrapping around. */
export const SCALE = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760, 2093];
const WIRE = '#1c2b2a';
/** The bulb hangs this far below its clip on the wire. */
const DROP = 13;

/** Height of the sagging wire at x for a canvas `w` wide: one gentle swag about every 200 px. */
export function wireY(x: number, w: number): number {
  const period = Math.max(150, w / Math.max(2, Math.round(w / 200))), k = x / period, l = k - Math.floor(k);
  return 9 + 22 * 4 * l * (1 - l);
}

export interface Bulb { x: number; y: number; c: string; ph: number; pop: number; hit: number }

/**
 * The string of lights. `on` is the time since the lights were switched on (-1 = still off; they come on one by one),
 * `chase` runs a wave of light along the string once (0..1.3, -1 = idle).
 */
export function createLights() {
  const self = {
    bulbs: [] as Bulb[],
    width: 0,
    on: -1,
    chase: -1,
    layout(w: number): void {
      const n = clamp(Math.round(w / 40), 7, 30);
      self.width = w; self.bulbs = [];
      for (let i = 0; i < n; i++) { const x = (i + 0.5) / n * w; self.bulbs.push({ x, y: wireY(x, w), c: BULBS[i % 5], ph: Math.random() * TAU, pop: 0, hit: 0 }); }
    },
    step(dt: number): void {
      if (self.on >= 0) self.on += dt;
      if (self.chase >= 0) { self.chase += dt / 0.7; if (self.chase > 1.3) self.chase = -1; }
      for (const b of self.bulbs) { if (b.pop > 0) b.pop = Math.max(0, b.pop - dt * 2.5); b.hit = Math.max(0, b.hit - dt * 1.8); }
    },
    /** Index of the bulb under p, or -1. Bulbs answer only once they are on. */
    at(p: { x: number; y: number }): number {
      return self.on > 0 ? self.bulbs.findIndex(b => Math.hypot(p.x - b.x, p.y - (b.y + DROP)) < 20) : -1;
    },
    /** Flash bulb i and return the note it plays. */
    tap(i: number): number { const b = self.bulbs[i]; b.pop = 1; b.hit = 1; return SCALE[i % SCALE.length]; },
    centres(): { x: number; y: number }[] { return self.bulbs.map(b => ({ x: b.x, y: b.y + DROP })); },
    draw(g: CanvasRenderingContext2D, t: number): void {
      if (self.on < 0) return;
      const L = self.bulbs, w = self.width;
      g.strokeStyle = WIRE; g.lineWidth = 2; g.beginPath();
      for (let x = -10; x <= w + 10; x += 8) { const y = wireY(x, w); if (x === -10) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke();
      L.forEach((b, i) => {
        const on = clamp((self.on - i * 0.07) * 6, 0, 1);
        const chase = self.chase >= 0 ? Math.max(0, 1 - Math.abs(self.chase * L.length - i) / 2.2) : 0;
        const br = clamp(on * (0.62 + 0.38 * Math.sin(t * 2.4 + b.ph)) + chase + b.hit, 0, 1.6), k = 1 + 0.35 * Math.sin(Math.min(1, b.pop) * Math.PI);
        g.save(); g.translate(b.x, b.y); g.fillStyle = WIRE; g.fillRect(-3, -1, 6, 6); g.translate(0, DROP); g.scale(k, k);
        g.fillStyle = mix('#26302f', b.c, clamp(0.35 + br * 0.65, 0, 1)); g.beginPath(); g.ellipse(0, 0, 6.2, 8.5, 0, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,255,255,' + clamp(0.25 + br * 0.4, 0, 0.8) + ')'; g.beginPath(); g.ellipse(-2, -3, 1.6, 2.6, -0.4, 0, TAU); g.fill();
        if (br > 0.05) {
          g.globalCompositeOperation = 'lighter';
          const gl = g.createRadialGradient(0, 0, 2, 0, 0, 30); gl.addColorStop(0, b.c); gl.addColorStop(1, 'rgba(0,0,0,0)');
          g.globalAlpha = clamp(br * 0.55, 0, 0.9); g.fillStyle = gl; g.fillRect(-30, -30, 60, 60);
        }
        g.restore();
      });
    },
  };
  return self;
}
export type Lights = ReturnType<typeof createLights>;
