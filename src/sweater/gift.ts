import { shade } from '@/shared/color';

const TAU = Math.PI * 2;
/** The box's size: every part of it (body, lid, bow) is drawn from these, open or closed. */
const BOX_W = 124, BOX_H = 56;
/** Wooden knitting needles and the little knobs on their ends. */
const NEEDLE = '#E2BE86', NEEDLE_EDGE = '#9C7444';

export interface GiftBox { x: number; y: number; red: string; cream: string }

export function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** Where the open box's lid leans against its right side (centre of its ribbon, and its turn). */
export function lidRest(o: GiftBox): { x: number; y: number; rot: number } { return { x: o.x + BOX_W * 0.58, y: o.y + 24, rot: 0.5 }; }
/** Where the lid sits when the box is closed. */
export function lidClosed(o: GiftBox): { x: number; y: number; rot: number } { return { x: o.x, y: o.y + 2, rot: 0 }; }

/** The box body with its ribbon and running stitch; its top edge is at `top`. */
function body(g: CanvasRenderingContext2D, x: number, top: number, red: string, cream: string): void {
  g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = 10; g.shadowOffsetY = 5; g.fillStyle = red; rrect(g, x - BOX_W / 2, top, BOX_W, BOX_H, 7); g.fill(); g.shadowColor = 'transparent';
  g.fillStyle = cream; g.fillRect(x - 10, top, 20, BOX_H);
  g.strokeStyle = shade(red, -0.2); g.lineWidth = 1.5; g.setLineDash([5, 5]); rrect(g, x - BOX_W / 2 + 5, top + 5, BOX_W - 10, BOX_H - 10, 4); g.stroke(); g.setLineDash([]);
}
/** The ribbon bow, its knot at (x, y). */
function bow(g: CanvasRenderingContext2D, x: number, y: number, cream: string): void {
  g.fillStyle = cream; for (const sd of [-1, 1]) { g.beginPath(); g.ellipse(x + sd * 15, y - 1, 14, 8, sd * 0.5, 0, TAU); g.fill(); }
  g.fillStyle = shade(cream, -0.12); g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill();
}

/**
 * The lid, centred on its ribbon at (cx, cy) and turned by `rot`: the same red cloth as the box with a running
 * stitch along it. `lift` (0..1) adds the shadow it casts while it is in the air.
 */
export function drawGiftLid(g: CanvasRenderingContext2D, o: GiftBox, cx: number, cy: number, rot: number, lift = 0): void {
  const { red, cream } = o, w = BOX_W * 1.04;
  g.save(); g.translate(cx, cy); g.rotate(rot);
  if (lift > 0) { g.shadowColor = 'rgba(0,0,0,' + (0.3 * lift).toFixed(3) + ')'; g.shadowBlur = 10 * lift; g.shadowOffsetY = 6 * lift; }
  g.fillStyle = shade(red, -0.12); rrect(g, -w / 2, -10, w, 20, 5); g.fill(); g.shadowColor = 'transparent';
  g.strokeStyle = shade(red, -0.32); g.lineWidth = 1.5; g.setLineDash([5, 5]); rrect(g, -w / 2 + 4, -6, w - 8, 12, 3); g.stroke(); g.setLineDash([]);
  g.fillStyle = cream; g.fillRect(-10, -10, 20, 20);
  g.restore();
}

/**
 * The open gift box on the pad at (x, y). 'back' is the shadow, the box's far rim and (unless `lid` is false, while
 * the lid is still in the air) the lid leaning on it; 'front' is the box body with its ribbon and bow, drawn over a
 * hat that is still inside.
 */
export function drawGift(g: CanvasRenderingContext2D, part: 'back' | 'front', o: GiftBox, lid = true): void {
  const { x, y, red, cream } = o, top = y + 4;
  g.save();
  if (part === 'back') {
    g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x, top + BOX_H + 4, BOX_W * 0.6, 9, 0, 0, TAU); g.fill();
    g.fillStyle = shade(red, -0.3); rrect(g, x - BOX_W / 2 + 4, top - 8, BOX_W - 8, 20, 4); g.fill();
    if (lid) { const r = lidRest(o); drawGiftLid(g, o, r.x, r.y, r.rot); }
  } else {
    body(g, x, top, red, cream);
    bow(g, x, top + 2, cream);
  }
  g.restore();
}

/**
 * The closed box while a hat is being knitted inside: body, lid and bow. It rocks about its bottom edge by `wob`
 * (radians) and hops `hop` px; `drop` px pushes the whole box down (it rises into place from below).
 */
export function drawClosedGift(g: CanvasRenderingContext2D, o: GiftBox, wob: number, hop: number, drop: number): void {
  const { x, y, red, cream } = o, top = y + 4 + drop, base = top + BOX_H, sq = hop * 0.006;
  g.save();
  g.fillStyle = 'rgba(0,0,0,' + (0.3 - hop * 0.012).toFixed(3) + ')'; g.beginPath(); g.ellipse(x, base + 4, BOX_W * (0.6 - hop * 0.008), 9, 0, 0, TAU); g.fill();
  g.translate(x, base - hop); g.rotate(wob); g.scale(1 - sq, 1 + sq); g.translate(-x, -base);
  body(g, x, top, red, cream);
  const l = lidClosed(o); drawGiftLid(g, o, l.x, l.y + drop, l.rot);
  bow(g, x, top - 4, cream);
  g.restore();
}

/**
 * A ball of yarn at (x, y), radius r, wound in its colour and turning by `spin`, with two wooden knitting needles
 * stuck through it. `k` scales it (0 = gone).
 */
export function drawYarnBall(g: CanvasRenderingContext2D, x: number, y: number, r: number, spin: number, col: string, k = 1): void {
  if (k <= 0.01) return;
  const dark = shade(col, -0.26), light = shade(col, 0.22);
  g.save(); g.translate(x, y); g.scale(k, k); g.lineCap = 'round';
  for (const sd of [-1, 1]) {
    g.save(); g.rotate(sd * 0.5);
    g.strokeStyle = NEEDLE_EDGE; g.lineWidth = 4.4; g.beginPath(); g.moveTo(0, -r * 1.95); g.lineTo(0, r * 1.15); g.stroke();
    g.strokeStyle = NEEDLE; g.lineWidth = 2.6; g.beginPath(); g.moveTo(0, -r * 1.95); g.lineTo(0, r * 1.15); g.stroke();
    g.fillStyle = NEEDLE_EDGE; g.beginPath(); g.arc(0, -r * 1.95, 4.2, 0, TAU); g.fill();
    g.restore();
  }
  g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = 8; g.shadowOffsetY = 4;
  g.fillStyle = col; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); g.shadowColor = 'transparent';
  g.save(); g.beginPath(); g.arc(0, 0, r, 0, TAU); g.clip();
  /* wound strands: bands of yarn around the ball at different angles, each turning at its own pace so the ball rolls */
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + spin * (0.6 + (i % 3) * 0.25), ry = r * (0.3 + (i % 4) * 0.16);
    g.save(); g.rotate(a);
    g.strokeStyle = dark; g.lineWidth = 2.6; g.beginPath(); g.ellipse(0, 0, r * 1.02, ry, 0, 0, TAU); g.stroke();
    g.strokeStyle = light; g.lineWidth = 1.3; g.beginPath(); g.ellipse(0, -0.8, r * 1.02, ry, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    g.restore();
  }
  const sh = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.05);
  sh.addColorStop(0, 'rgba(255,255,255,.22)'); sh.addColorStop(0.55, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,.28)');
  g.fillStyle = sh; g.fillRect(-r, -r, r * 2, r * 2);
  g.restore();
  g.restore();
}

/** The strand of yarn from the ball (bx, by) down into the box's lid at (x, y); `t` makes it sway. Dark under-ply and light top-ply, like the fabric's stitches. */
export function drawYarnStrand(g: CanvasRenderingContext2D, bx: number, by: number, x: number, y: number, t: number, col: string): void {
  const sway = Math.sin(t * 5.2) * 9, mx = (bx + x) / 2;
  g.save(); g.lineCap = 'round';
  for (const [c, w] of [[shade(col, -0.26), 3.6], [col, 2]] as const) {
    g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(bx, by);
    g.bezierCurveTo(bx + 18 + sway, by + 14, mx - 22 - sway, y - 18, x, y); g.stroke();
  }
  g.restore();
}
