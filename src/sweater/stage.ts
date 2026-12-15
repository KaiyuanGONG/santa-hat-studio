import { drawWornSkin } from '@/lib/wornSkin';
import { drawPortrait } from '@/lib/portraitCanvas';
import { defaultFit, normalizeFit } from '@/shared/portrait';
import { flingVelocity, launch, stepFlight } from '@/shared/fling';
import { drawHat, drawSkin, type Skin } from '@/shared/hats/render';
import { stackSlots, type Slot } from '@/shared/placement';
import { rarityRank, type Rarity } from '@/shared/rarity';
import type { Anchor, HatImage, HatSpec, Palette, PortraitFit } from '@/shared/types';
import { createFabric, designCells, fabricGrid, MAX_DPR, nameMask, type FabricGrid } from './fabric';
import { drawClosedGift, drawGift, drawGiftLid, drawYarnBall, drawYarnStrand, lidClosed, lidRest, rrect } from './gift';
import { drawPatchFrame, patchRadius } from './patch';
import { createLights } from './lights';
import { burst, drawParticles, hatColors, RAINBOW, sparkle, stepParticles, TIER_COLOR, tierBurst, type Particle } from './particles';
import { buzz, createSfx } from './sfx';
import { createFlakes, drawSnow, stepSnow } from './snow';

export interface StageHat {
  id: string; spec: HatSpec; image: HatImage | null; by: string; rarity: Rarity;
  /** Finished home sample, with the hat already drawn into the portrait. */
  print?: HTMLImageElement;
}
export type HintKey = 'hint.view' | 'hint.knitting' | 'hint.opening' | 'hint.aiFailed' | 'hint.fling' | 'hint.miss' | 'hint.miss2' | 'hint.tooSlow' | 'hint.landed' | 'hint.unravel' | '';
export interface StagePage { home?: boolean; fit?: PortraitFit | null; name: string; avatar: CanvasImageSource; anchor: Anchor; palette: Palette }
export interface StageOptions {
  canvas: HTMLCanvasElement; page: StagePage; hats: StageHat[]; labelBottom: number; reducedMotion: boolean; muted: boolean;
  /** Where the page's bottom dock (hint, buttons) begins, in canvas px; the gift box sits above it. Absent: DOCK_RESERVE above the bottom. */
  dockTop?: number;
  onHint(k: HintKey): void; onReady(): void; onLanded(hat: StageHat): void; onHatTap(hat: StageHat): void;
}
type Flow = 'view' | 'aim' | 'landed';
type FlowEvent = 'offer' | 'cancel' | 'land' | 'setPage';
export interface StageDebug {
  fabric: 'knit' | 'ready' | 'unravel'; flow: Flow; stack: number;
  fly: { x: number; y: number; size: number; onPad: boolean } | null; target: { x: number; y: number; w: number } | null; lights: { x: number; y: number }[];
  /** Where a tap hits each landed worn hat, bottom first (the centre hatAt tests against). */
  worn: { x: number; y: number }[];
  /** The closed box is on the pad, a hat being knitted inside (startKnitting until the lid pops). */
  knitting: boolean;
  paused: boolean;
  /** Frames the loop has drawn since the stage was created. */
  draws: number;
  /** What the name band knits: the name, or MERRY XMAS for a name the fabric cannot knit. */
  band: 'name' | 'xmas';
}
export interface Stage {
  /** The label's bottom edge, and (optionally) the dock's top edge: the pad moves so the box stays clear of the dock. */
  setFit(fit?: PortraitFit | null): void;
  /** Redraw the name band without replaying the entrance when the language or name changes. */
  setHomeName(name: string): void;
  resize(labelBottom: number, dockTop?: number): void; setPage(page: StagePage, hats: StageHat[]): void; offerHat(hat: StageHat): void; landOffer(): boolean;
  cancelOffer(): void; setMuted(m: boolean): void; debug(): StageDebug; destroy(): void;
  /** Take a worn (or just-landed) hat off the head with a small pop; the hats above it drop into place. A pending landing report for it is dropped. */
  removeHat(id: string): void;
  /**
   * Wear exactly `hats` (bottom first; matched by id): hats no longer listed leave with removeHat's pop, new ones drop in
   * as on the page's first showing, kept ones slide to their new slots. Safe to repeat. While paused the change is made
   * at once and its animation plays when the stage resumes.
   */
  wear(hats: StageHat[]): void;
  /** Play one of the stage's sounds (silent when muted or before the first gesture). */
  play(name: 'whoosh' | 'shimmer'): void;
  /** Close the box on the pad and knit: it wobbles, a yarn ball spins above it, hint 'hint.opening'. cancelOffer() ends it. */
  startKnitting(): void;
  /**
   * The knitted hat is ready: the lid pops with a burst in the hat's tier colour and the hat rises onto the pad with
   * its picture already on (the stage waits up to 4 s for the picture to decode). Without startKnitting() first it is offerHat(hat).
   */
  reveal(hat: StageHat): void;
  /** While paused nothing is stepped or drawn (the last frame stays on screen) and pointer input is ignored. */
  setPaused(p: boolean): void;
}

const FLOW: Record<Flow, Record<FlowEvent, Flow>> = {
  view: { offer: 'aim', cancel: 'view', land: 'view', setPage: 'view' },
  aim: { offer: 'aim', cancel: 'view', land: 'landed', setPage: 'view' },
  landed: { offer: 'aim', cancel: 'view', land: 'landed', setPage: 'view' },
};
/**
 * Calls `fn` at every tap anywhere on the page, before the page's own handlers (a capturing `pointerup` and `click` on
 * the document): sound unlocks from the first button a friend taps, not only from a touch on the canvas. `pointerup`
 * and `click` are user activations on iOS; a touch `pointerdown` is not. Returns the undo.
 */
export function onAnyTap(doc: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>, fn: () => void): () => void {
  const on = () => fn(), opts = { capture: true };
  doc.addEventListener('pointerup', on, opts); doc.addEventListener('click', on, opts);
  return () => { doc.removeEventListener('pointerup', on, opts); doc.removeEventListener('click', on, opts); };
}

/** What the gift flow does next: a hat is offered (aim), lands on the head (landed), or is put away (view). */
export function nextFlow(flow: Flow, ev: FlowEvent): Flow { return FLOW[flow][ev]; }

/** The pad's usual place, this far above the bottom edge. */
const PAD_LOW = 150;
/** How far the box reaches below the pad line: body (60 px) and its shadow (to 73 px), plus a small gap. */
const BOX_BELOW = 78;
/** The dock's usual height (one-line hint over the buttons) when the page has not said where it begins. */
export const DOCK_RESERVE = 104;
/**
 * The pad line (the gift box's top edge, the offered hat's cuff) for a stage `H` px tall whose bottom dock begins at
 * `dockTop`: the usual low place, raised just enough that the box and its shadow end above the dock (the hint and the
 * buttons never cover the box, the yarn ball or the hat on the pad).
 */
export function padLine(H: number, dockTop: number): number { return Math.min(H - PAD_LOW, dockTop - BOX_BELOW); }

/**
 * A held hat let go with its cuff point near the target lands there, however fast or slowly it was let go: within
 * 0.55 of the larger of the slot's width and the held hat's own width (the slot shrinks as hats stack while the hat in
 * the hand stays full size), or inside the original box of 0.5 slot widths across and 0.55 up or down.
 */
export function dropLands(cuff: { x: number; y: number }, target: { x: number; y: number; w: number }, held: number): boolean {
  const dx = Math.abs(cuff.x - target.x), dy = Math.abs(cuff.y - target.y);
  return Math.hypot(dx, dy) < Math.max(target.w, held) * 0.55 || (dx < target.w * 0.5 && dy < target.w * 0.55);
}

/**
 * How the head goes from wearing `current` to wearing `next` (ids, bottom first): the ids that leave, and for each hat
 * of `next` (each id once) its index in `current`, or null for a hat that comes in.
 */
export function planWear(current: string[], next: string[]): { gone: string[]; order: (number | null)[] } {
  const ids = [...new Set(next)], keep = new Set(ids);
  return { gone: current.filter(id => !keep.has(id)), order: ids.map(id => { const i = current.indexOf(id); return i < 0 ? null : i; }) };
}

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeBack = (t: number): number => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const SWAP_RATE = 2.2;      // AI cross-fade: mix per second
const SWAP_DELAY = 1.6;     // s after the offered hat finished knitting before its AI picture fades in
const STALE_POINTER_MS = 1500;   // a recorded pointer silent this long lost its pointerup: a new press replaces it
const SIGN_DELAY = 1200;    // ms from landing to onLanded (the prototype opened the sign sheet after this)
const IDLE_FRAME_MS = 1000 / 30 - 4;   // when nothing animates the loop draws at most every this many ms (30 fps)
const BOX_RISE = 0.5;       // s for the closed box to rise onto the pad
const PICTURE_WAIT = 4;     // s the reveal waits for the hat's picture to decode before it opens on the knitted hat
const LID_FLIGHT = 0.7;     // s the popped lid takes to land against the box
const BALL_GONE = 0.3;      // s for the yarn ball to be pulled into the box after the pop
const GLINT = 0.7;          // s one glint on a worn SSR/UR hat lasts

/** A hat's appearance: knitted spec, plus its AI picture once loaded. `announce` = play a shimmer when it fades in. */
interface Look { hat: StageHat; skin: Skin; fineAt: number | null; announce: boolean; loading: string | null }
/** A hat on the head, with its springs (tilt th, squash sq) and drop-in state (dy, vy). */
interface Worn { look: Look; dy: number; vy: number; th: number; thv: number; sq: number; sqv: number; tilt0: number; landed: boolean; hit: boolean; bounced: boolean; delay: number; glint: Glint }
/** A worn SSR/UR hat's sparkle: next start time, and the running one's age (-1 = none) and spot (fractions of the hat's width, from the cuff point). */
interface Glint { next: number; age: number; x: number; y: number; hue: number }
/** The offered hat: knitting in the box (prog < 1), resting on the pad, held, or flying. */
interface Fly { look: Look; x: number; y: number; vx: number; vy: number; rot: number; vr: number; size: number; prog: number; pop: number; onPad: boolean; held: boolean; off: { x: number; y: number }; trail: { x: number; y: number; t: number }[] }
interface Pt { x: number; y: number; t: number }
/**
 * The box ritual for a knitted hat: the closed box rising and wobbling (lid < 0), then, once reveal() handed it the
 * hat and its picture is ready, the lid flying off (lid 0..1) while the hat rises out onto the pad.
 */
interface Opening { age: number; spin: number; look: Look | null; waited: number; lid: number }
/** A ring around a reveal: a running stitch spreading out, or (soft) a glow that fades in and out where it is. */
interface Ring { x: number; y: number; r: Rarity; age: number; dur: number; r0: number; r1: number; soft: boolean }

export function createStage(o: StageOptions): Stage {
  const { canvas } = o, reduced = o.reducedMotion;
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  const sfx = createSfx(o.muted), lights = createLights(), flakes = createFlakes(), images = new Set<HTMLImageElement>();
  const prevTouch = canvas.style.touchAction; canvas.style.touchAction = 'none';

  let P = o.page, W = 0, H = 0, dpr = 1, u = 0, size = 200, acx = 0, acy = 0, pad = { x: 0, y: 0 }, labelBottom = o.labelBottom;
  let dockTop: number | null = o.dockTop ?? null;
  let nameBand: 'name' | 'xmas' = 'name';
  let pose = P.fit ? normalizeFit(P.fit) : defaultFit(P.anchor);
  let grid: FabricGrid = fabricGrid(1, 1), d0 = -1, fab = createFabric({ width: 1, height: 1, palette: P.palette, cells: new Uint8Array(1), grid });
  let phase: 'knit' | 'ready' | 'unravel' = 'knit', pending: { page: StagePage; looks: Look[] } | null = null;
  let flow: Flow = 'view', stack: Worn[] = [], fly: Fly | null = null, parts: Particle[] = [];
  let t = 0, last = -1, raf = 0, dead = false, hint: HintKey = '', readyPending = false, queued: StageHat | null = null, pointer: number | null = null;
  /** When the active pointer last sent an event (performance.now() ms): a pointer silent for long has lost its pointerup. */
  let pointerAt = 0;
  let signTimer: ReturnType<typeof setTimeout> | null = null, signLook: Look | null = null;
  let offered: Look | null = null;   // the hat of the current offer, from startOffer until the next offer, cancel or page change (it may have landed)
  let bob = 0, lean = 0, leanV = 0, drive = 0, shake = 0, misses = 0, patchIn = 0;
  let press: { x: number; px: number; py: number; moved: boolean } | null = null, hover: { px: number; py: number } | null = null;
  let bulge = 0, bulgeV = 0, bx = 0, by = 0;
  let opening: Opening | null = null, rings: Ring[] = [], paused = false, draws = 0;
  /** startKnitting() asked for before the sweater could show it (still knitting in, or a page change): starts when ready, with the hat reveal() gave it, if any. */
  let knitQueued: { hat: StageHat | null } | null = null;
  let ballSpot = { x: 0, y: 0, k: 1, above: true }, lidHop = 46;

  function setHint(k: HintKey): void { if (k === hint) return; hint = k; o.onHint(k); }
  /** Drop a pending landed report (page change, destroy). */
  function clearSign(): void { if (signTimer) clearTimeout(signTimer); signTimer = null; signLook = null; }
  /** Report a landed hat now if its report is still pending, so it is reported exactly once. */
  function flushSign(): void { const L = signLook; clearSign(); if (L) o.onLanded(L.hat); }

  /* ---------- layout ---------- */
  function layout(): void {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height); dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    u = Math.min(W, 520); grid = fabricGrid(W, H, P.home);
    size = Math.min(u * 0.54, H * 0.26, 270); acx = W / 2; acy = H * (P.home ? 0.515 : 0.565);
    placePad();
    const first = Math.ceil((acy + size / 2 + 26) / grid.sh); d0 = ((first + 13) * grid.sh < H - 66) ? first : -1;
    lights.layout(W);
  }
  /** The pad (above the dock), and the yarn ball and the lid's hop, which follow it. */
  function placePad(): void {
    pad = { x: W / 2, y: padLine(H, dockTop ?? H - DOCK_RESERVE) };
    /* The yarn ball sits above the box where there is room under the avatar patch (bottom edge, border, bob and shadow
       included); on short stages it sits beside the box, shrunk if need be, so it never covers the patch. */
    const patchBottom = acy + size / 2 + 18, reach = 56;   // needle tips and knobs rise ~56 px above the ball's centre at full size
    if (pad.y - 66 - reach >= patchBottom) ballSpot = { x: pad.x, y: pad.y - 66, k: 1, above: true };
    else { const y = pad.y + 30; ballSpot = { x: pad.x - 100, y, k: clamp((y - patchBottom) / reach, 0.6, 1), above: false }; }
    lidHop = clamp(pad.y + 2 - 31 - 4 - patchBottom, 0, 46);   // the lid tilted to rest reaches 31 px above its centre
  }
  function buildFabric(knitted: boolean): void {
    const m = nameMask(P.name, grid.cols, grid.n1 - grid.n0);   // null: a name the fabric cannot knit gets MERRY XMAS
    nameBand = m ? 'name' : 'xmas';
    const cells = designCells({ cols: grid.cols, rows: grid.rows, n0: grid.n0, n1: grid.n1, d0, band: nameBand, nameMask: (c, r) => !!m && m(c, r - grid.n0) });
    fab.release();                                             // the old fabric's full-screen canvas goes at once
    fab = createFabric({ width: W, height: H, palette: P.palette, cells, grid });
    if (knitted) fab.setKnitted(fab.total);
  }
  /** The fabric is fully knitted; the hint and onReady follow at the start of the next frame, never inside a public call. */
  function becomeReady(): void { phase = 'ready'; lights.on = 0; readyPending = true; }
  function canOffer(): boolean { return phase === 'ready' && patchIn >= 1 && !readyPending && !pending; }
  /** The closed box rises onto the pad and the yarn starts working; `hat` is set when reveal() came before the box could show. */
  function beginKnitting(hat: StageHat | null): void {
    fly = null; offered = null; parts.length = 0; rings = [];
    opening = { age: 0, spin: 0, look: hat ? makeLook(hat, false) : null, waited: 0, lid: -1 };
    flow = nextFlow(flow, 'offer'); misses = 0; setHint('hint.opening');
  }
  function startOffer(hat: StageHat): void {
    opening = null; knitQueued = null; const b = baseAnchor();
    fly = { look: makeLook(hat, true), x: pad.x, y: pad.y + 12, vx: 0, vy: 0, rot: 0, vr: 0, size: Math.min(150, b.w * 1.05), prog: 0, pop: 0, onPad: true, held: false, off: { x: 0, y: 0 }, trail: [] };
    offered = fly.look;
    flow = nextFlow(flow, 'offer'); misses = 0; setHint('hint.knitting');
  }

  /* ---------- hats and their AI pictures ---------- */
  function makeLook(hat: StageHat, announce: boolean): Look {
    const L: Look = { hat, skin: { spec: hat.spec, img: null, meta: null, mix: 0 }, fineAt: null, announce, loading: null };
    if (hat.image && !hat.print) loadPicture(L, hat.image);
    return L;
  }
  function loadPicture(L: Look, image: HatImage): void {
    const im = new Image(); images.add(im); L.loading = image.url; im.src = image.url;
    im.decode().then(() => {
      images.delete(im);                                     // the set holds loads in flight only (destroy aborts them)
      if (dead || L.loading !== image.url) return;
      L.skin.img = im; L.skin.meta = { w: image.w, h: image.h, ax: image.ax, ay: image.ay, bw: image.bw };
      if (!L.announce && L.fineAt == null) L.fineAt = t;     // worn hats fade in as soon as the picture is ready
    }).catch(() => { images.delete(im); if (L.loading === image.url) L.loading = null; });   // the knitted hat simply stays
  }
  /** Cross-fade to the AI picture once it is loaded and its time has come. */
  function swapStep(L: Look, dt: number, at?: Fly): void {
    const s = L.skin; if (!s.img || s.mix >= 1 || L.fineAt == null || t <= L.fineAt) return;
    if (s.mix === 0 && L.announce) {
      L.announce = false; sfx.shimmer();
      if (at) burst(parts, at.x, at.y - at.size * 0.3, ['#FFF8EA', P.palette.accent], 10, true);
    }
    s.mix = reduced ? 1 : Math.min(1, s.mix + dt * SWAP_RATE);
  }
  function applyPage(page: StagePage, looks: Look[]): void {
    P = page;
    pose = P.fit ? normalizeFit(P.fit) : defaultFit(P.anchor);
    stack = looks.map((look, i) => ({ look, dy: reduced ? 0 : -H, vy: 0, th: 0, thv: 0, sq: 0, sqv: 0, tilt0: i ? -0.07 : 0, landed: reduced, hit: reduced, bounced: false, delay: 0.15 + i * 0.4, glint: newGlint() }));
    fly = null; offered = null; opening = null; rings = []; flow = nextFlow(flow, 'setPage'); misses = 0; patchIn = 0; lights.on = -1; readyPending = false; clearSign(); setHint(knitQueued ? 'hint.opening' : '');
    buildFabric(reduced); phase = 'knit';
    if (reduced) { becomeReady(); patchIn = 1; }
  }

  /* ---------- scene ---------- */
  function baseAnchor(): { x: number; y: number; w: number; tilt: number } {
    const a = pose, s = size, x0 = acx - s / 2, y0 = acy - s / 2 + bob;
    return { x: x0 + a.x * s, y: y0 + a.y * s, w: a.w * s, tilt: a.tilt };
  }
  function slots(extra = 0): Slot[] {
    const b = baseAnchor();
    if (stack.length + extra === 1) {
      const current = stack[0];
      return [{ x: b.x, y: b.y + (current?.dy ?? 0), w: b.w, a: b.tilt + (current?.th ?? 0) }];
    }
    return stackSlots({ base: b, count: stack.length + extra, avail: Math.max(60, b.y - labelBottom), lean, per: stack.map(h => ({ th: h.th, dy: h.dy, sq: h.sq })) });
  }
  /** Where the next hat must land: the cuff point of the slot above the stack. */
  function target(): Slot { const sl = slots(1); return sl[sl.length - 1]; }

  function drawPatch(k: number): void {
    const s = size, x = acx - s / 2, y = acy - s / 2 + bob, r = patchRadius(s), p = P.palette;
    g.save(); g.translate(acx, acy); g.scale(k, k); g.rotate(lean * 0.06); g.translate(-acx, -acy);
    drawPatchFrame(g, x, y, s, p);   // shared with the share card (patch.ts)
    drawPortrait(g, stack[0]?.look.hat.print ?? P.avatar, null, pose, x, y, s, r);
    g.restore();
  }
  function drawStack(): void {
    const sl = slots();
    stack.forEach((h, i) => {
      const q = sl[i];
      g.save();
      // A deliberately cropped close-up must not spill over the room controls or the page title.
      if (h.landed && stack.length === 1 && (pose.w > 0.65 || P.fit)) {
        rrect(g, acx - size / 2, acy - size / 2 + bob, size, size, patchRadius(size)); g.clip();
      }
      g.translate(q.x, q.y); g.rotate(q.a); g.scale(1 + h.sq * 0.12, 1 - h.sq * 0.2);
      if (stack.length === 1) drawWornSkin(g, P.avatar, h.look.skin, pose, q.w);
      else {
        g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = 8; g.shadowOffsetY = 4;
        drawSkin(g, h.look.skin, 0, 0, q.w);
      }
      g.shadowColor = 'transparent'; drawGlint(h, q.w); g.restore();
    });
  }
  function drawGuide(): void {
    const f = fly; if (!(f && f.onPad && !f.held && f.prog >= 1)) return;
    const { x, y } = pad, tg = target();
    g.save(); g.strokeStyle = P.palette.cream; g.lineWidth = 3; g.setLineDash([2, 12]); g.lineCap = 'round'; g.lineDashOffset = -t * 40;
    g.beginPath(); g.moveTo(x, y - 96); g.quadraticCurveTo(x + 40, (y + tg.y) / 2, tg.x, tg.y - tg.w * 1.25); g.stroke(); g.setLineDash([]);
    const pulse = 1 + Math.sin(t * 5) * 0.06; g.strokeStyle = P.palette.accent; g.lineWidth = 3.5; g.setLineDash([8, 8]); g.lineDashOffset = t * 30;
    g.beginPath(); g.ellipse(tg.x, tg.y - 2, tg.w * 0.56 * pulse, tg.w * 0.2 * pulse, tg.a, 0, TAU); g.stroke(); g.restore();
  }
  function drawFly(): void {
    const f = fly; if (!f) return;
    g.save();
    if (f.prog < 1) drawHat(g, f.look.hat.spec, f.x, f.y, f.size, 0, 1, f.prog);
    else {
      const k = f.pop < 1 ? easeBack(f.pop) : 1, sp = Math.hypot(f.vx, f.vy), st = f.held || f.onPad ? 0 : clamp(sp / 4200, 0, 0.16);
      g.translate(f.x, f.y); g.rotate(f.rot); g.scale((1 - st) * k, (1 + st) * k);
      g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = 10; g.shadowOffsetY = 6; drawSkin(g, f.look.skin, 0, 0, f.size);
    }
    g.restore();
  }
  /** The gift box on the pad (one object, refreshed per frame: no allocation). */
  const box = { x: 0, y: 0, red: '', cream: '' };
  function giftBox(): typeof box { box.x = pad.x; box.y = pad.y; box.red = P.palette.xmas; box.cream = P.palette.cream; return box; }
  /**
   * The closed box knitting with its yarn ball ('closed'), or, after the pop, the lid sliding off to the right and the
   * ball being pulled into the box ('after', drawn behind the rising hat so neither ever crosses it).
   */
  function drawOpening(op: Opening, part: 'closed' | 'after'): void {
    const tt = reduced ? 0 : t, rise = reduced ? 1 : clamp(op.age / BOX_RISE, 0, 1), drop = (1 - easeBack(rise)) * 130, bs = ballSpot;
    const ballK = part === 'closed' ? (reduced ? 1 : easeBack(clamp((op.age - BOX_RISE * 0.6) / 0.4, 0, 1))) : 1 - clamp(op.lid * LID_FLIGHT / BALL_GONE, 0, 1);
    const sink = part === 'after' ? 1 - ballK : 0, col = P.palette.accent;
    const bx0 = lerp(bs.x, pad.x, sink), by0 = lerp(bs.y + Math.sin(tt * 2.2) * 3, pad.y + 20, sink);
    const r = (25 - Math.min(6, op.age * 0.5)) * bs.k;   // the ball gets smaller as its yarn is knitted up
    if (part === 'closed') {
      const beat = Math.pow(Math.max(0, Math.sin(tt * 2.4)), 4), wob = Math.sin(tt * 13) * 0.075 * beat + Math.sin(tt * 4.1) * 0.012, hop = beat * 5;
      if (ballK > 0.05) drawYarnStrand(g, bx0 + r * (bs.above ? 0.35 : 0.9) * ballK, by0 + r * (bs.above ? 0.9 : 0.3) * ballK, pad.x + 6, pad.y - 8 + drop - hop, tt, col);
      drawClosedGift(g, box, reduced ? 0 : wob, reduced ? 0 : hop, drop);
    }
    if (part === 'after' && op.lid < 1) {
      /* the lid hops off and slides to the right without turning over, so it never rises into the patch or lies across the hat */
      const a = lidClosed(box), b = lidRest(box), s = op.lid, e = 1 - Math.pow(1 - s, 3), over = Math.sin(s * Math.PI);
      drawGiftLid(g, box, lerp(a.x, b.x, e), lerp(a.y, b.y, s) - over * lidHop, lerp(a.rot, b.rot, e) + over * 0.25, over);
    }
    drawYarnBall(g, bx0, by0, r, op.spin, col, ballK);
  }
  function strokeRainbow(x: number, y: number, r: number, turn: number): void {
    for (let i = 0; i < 6; i++) { g.strokeStyle = RAINBOW[i]; g.beginPath(); g.arc(x, y, r, turn + i * TAU / 6, turn + (i + 1) * TAU / 6); g.stroke(); }
  }
  function drawRings(): void {
    for (const R of rings) {
      if (R.age < 0) continue;
      const k = clamp(R.age / R.dur, 0, 1);
      g.save();
      if (R.soft) {
        /* a glow that swells and fades where it is: no movement, so it also serves reduced motion */
        const a = Math.sin(k * Math.PI), rad = R.r1, rg = g.createRadialGradient(R.x, R.y, rad * 0.35, R.x, R.y, rad);
        const c = R.r === 'SSR' ? '#FFF3FB' : TIER_COLOR[R.r];
        rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(0.62, c); rg.addColorStop(1, 'rgba(0,0,0,0)');
        g.globalAlpha = a * (R.r === 'SSR' ? 0.28 : 0.5); g.fillStyle = rg; g.fillRect(R.x - rad, R.y - rad, rad * 2, rad * 2);
        if (R.r === 'SSR') { g.globalAlpha = a * 0.5; g.lineWidth = 7; strokeRainbow(R.x, R.y, rad * 0.62, 0); }
      } else {
        /* a running stitch spreading out from the box */
        const rad = lerp(R.r0, R.r1, 1 - Math.pow(1 - k, 3));
        g.globalAlpha = 1 - k; g.lineWidth = 2 + 4 * (1 - k); g.lineCap = 'round'; g.setLineDash([2, 9]); g.lineDashOffset = -R.age * 30;
        if (R.r === 'SSR') strokeRainbow(R.x, R.y, rad, R.age * 2);
        else { g.strokeStyle = TIER_COLOR[R.r]; g.beginPath(); g.arc(R.x, R.y, rad, 0, TAU); g.stroke(); }
      }
      g.restore();
    }
  }
  /** A worn SSR/UR hat's glint, in the hat's own frame (origin at its cuff point, `w` its width). */
  function drawGlint(h: Worn, w: number): void {
    const gl = h.glint; if (gl.age < 0) return;
    const k = Math.sin(clamp(gl.age / GLINT, 0, 1) * Math.PI), r = w * 0.1 * k, x = gl.x * w, y = gl.y * w;
    const c = h.look.hat.rarity === 'UR' ? TIER_COLOR.UR : RAINBOW[gl.hue];
    g.save(); g.translate(x, y); g.globalCompositeOperation = 'lighter';
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, r * 1.6); rg.addColorStop(0, c); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 0.7 * k; g.fillStyle = rg; g.fillRect(-r * 1.6, -r * 1.6, r * 3.2, r * 3.2);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = k; g.rotate(gl.age * 1.2);
    g.fillStyle = '#FFFDF2'; sparkle(g, r); g.rotate(Math.PI / 4); sparkle(g, r * 0.45);
    g.restore();
  }

  function draw(): void {
    g.save(); if (shake > 0) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    const snowT = reduced ? 0 : t, ready = phase === 'ready';
    fab.draw(g, { time: t, bulge: ready ? { x: bx, y: by, k: bulge } : null });
    if (ready) {
      // Let both depths of snow pass behind the portrait, never across the eyes.
      drawSnow(g, flakes, 0, W, H, snowT);
      drawSnow(g, flakes, 1, W, H, snowT);
    }
    if (patchIn > 0) {
      drawPatch(patchIn < 1 ? easeBack(patchIn) : 1);
      if (patchIn >= 1) {
        if (!stack[0]?.look.hat.print) drawStack();
        const op = opening;
        if (flow === 'aim' && op && op.lid < 0) { giftBox(); drawOpening(op, 'closed'); }
        else if (flow === 'aim') {
          const b = giftBox(), inBox = fly && fly.onPad && !fly.held;
          drawGift(g, 'back', b, !op);
          if (op) drawOpening(op, 'after');
          if (inBox) { drawFly(); drawGift(g, 'front', b); } else { drawGift(g, 'front', b); drawFly(); }
          if (!op) drawGuide();
        } else drawFly();
        drawRings();
        drawParticles(g, parts);
      }
    }
    lights.draw(g, t);
    g.restore();
  }

  /* ---------- physics ---------- */
  function newGlint(): Glint { return { next: t + 2.5 + Math.random() * 1.5, age: -1, x: 0, y: 0, hue: 0 }; }
  /** Worn SSR and UR hats glint now and then: a sparkle at a random spot on the hat every 2.5–4 s. */
  function stepGlint(h: Worn, dt: number): void {
    const gl = h.glint, r = h.look.hat.rarity;
    if (reduced || !h.landed || (r !== 'SSR' && r !== 'UR')) { gl.age = -1; return; }
    if (gl.age >= 0) { gl.age += dt; if (gl.age >= GLINT) { gl.age = -1; gl.next = t + 2.5 + Math.random() * 1.5; } return; }
    if (t < gl.next) return;
    const a = Math.random() * TAU, d = Math.sqrt(Math.random());   // a spot inside the hat's dome
    gl.age = 0; gl.x = Math.cos(a) * d * 0.3; gl.y = -0.4 + Math.sin(a) * d * 0.26; gl.hue = Math.floor(Math.random() * 6);
  }
  /** The ritual's clock: the box rises, the yarn clicks, and once the hat (and its picture) is ready the lid pops. */
  function stepOpening(op: Opening, dt: number): void {
    op.age += dt; if (!reduced) op.spin += dt * 4.5;
    if (op.lid >= 0) { op.lid = reduced ? 1 : Math.min(1, op.lid + dt / LID_FLIGHT); if (op.lid >= 1) opening = null; return; }
    if (!reduced && Math.floor(op.age / 0.32) !== Math.floor((op.age - dt) / 0.32)) sfx.tick();   // the needles at work
    const L = op.look; if (!L || op.age < BOX_RISE) return;
    op.waited += dt;
    if (L.hat.image && !L.skin.img && L.loading && op.waited < PICTURE_WAIT) return;   // the picture is still decoding
    popLid(op, L);
  }
  function popLid(op: Opening, L: Look): void {
    const b = baseAnchor(), r = L.hat.rarity, x = pad.x, y = pad.y - 6;
    if (L.skin.img) L.skin.mix = 1;                // the picture is on already; one arriving later fades in (see loadPicture)
    fly = { look: L, x: pad.x, y: pad.y + (reduced ? 12 : 66), vx: 0, vy: 0, rot: 0, vr: 0, size: Math.min(150, b.w * 1.05), prog: 1, pop: reduced ? 1 : 0, onPad: true, held: false, off: { x: 0, y: 0 }, trail: [] };
    offered = L; op.lid = 0; misses = 0; if (reduced) opening = null;
    if (reduced) rings.push({ x, y: y - 30, r, age: 0, dur: 0.9, r0: 90, r1: 90, soft: true });
    else {
      tierBurst(parts, x, y, r);
      const n = r === 'UR' ? 3 : r === 'SR' || r === 'SSR' ? 2 : 1, reach = 70 + rarityRank(r) * 28;
      for (let i = 0; i < n; i++) rings.push({ x, y, r, age: -i * 0.14, dur: 0.75 + i * 0.1, r0: 24, r1: reach + i * 26, soft: false });
      if (r === 'SSR' || r === 'UR') rings.push({ x, y: y - 30, r, age: 0, dur: 1.1, r0: reach * 1.2, r1: reach * 1.2, soft: true });
      shake = r === 'UR' ? 8 : r === 'SSR' ? 5 : 0;
    }
    sfx.thock(); sfx.jingle(); sfx.chime(); if (r === 'SSR' || r === 'UR') sfx.shimmer();
    buzz(r === 'UR' || r === 'SSR' ? [18, 40, 18, 40, 30] : [18, 40, 18]);
    setHint('hint.fling');
  }
  function stepRings(dt: number): void {
    let n = 0;
    for (const R of rings) { R.age += dt; if (R.age < R.dur) rings[n++] = R; }
    rings.length = n;
  }
  /** Something is moving besides the lights and snow: the loop runs at full rate. Otherwise it drops to 30 fps. */
  function busy(): boolean {
    if (pointer !== null || press || fly || queued || opening || knitQueued || pending || readyPending || phase !== 'ready' || patchIn < 1) return true;
    if (parts.length || rings.length || shake > 0 || lights.chase >= 0 || (lights.on >= 0 && lights.on < 3)) return true;
    for (const bl of lights.bulbs) if (bl.pop > 0 || bl.hit > 0) return true;   // a tapped bulb still flashing
    const tgt = hover ? 0.55 : 0;
    if (Math.abs(bulge - tgt) > 0.004 || Math.abs(bulgeV) > 0.02 || (hover && Math.abs(bx - hover.px) + Math.abs(by - hover.py) > 0.5)) return true;
    if (Math.abs(lean - drive) > 0.001 || Math.abs(leanV) > 0.01) return true;
    for (const h of stack) {
      if (!h.landed || h.glint.age >= 0 || Math.abs(h.th - h.tilt0) > 0.002 || Math.abs(h.thv) > 0.01 || Math.abs(h.sq) > 0.002 || Math.abs(h.sqv) > 0.02) return true;
      const m = h.look.skin.mix; if (m > 0 && m < 1) return true;
    }
    return false;
  }

  function step(dt: number): void {
    if (readyPending) { readyPending = false; setHint(knitQueued ? 'hint.opening' : 'hint.view'); o.onReady(); if (dead) return; }
    bob = reduced ? 0 : Math.sin(t * 1.7) * 3; shake = Math.max(0, shake - dt * 40);
    if (phase === 'knit') {
      const before = fab.knitted; fab.knitRows(Math.max(1, Math.round(fab.total * dt / 1.45)));
      if (Math.floor(fab.knitted / 6) !== Math.floor(before / 6)) sfx.tick();
      if (fab.knitted >= fab.total) becomeReady();
    }
    if (phase === 'unravel') {
      fab.setKnitted(Math.max(0, fab.knitted - fab.total * dt / 0.6)); if (Math.random() < 0.4) sfx.tick(); patchIn = 0;
      if (fab.knitted <= 0 && pending) { const n = pending; pending = null; applyPage(n.page, n.looks); }
    }
    if (phase !== 'unravel' && fab.knitted * grid.sh > acy + size * 0.62) patchIn = Math.min(1, patchIn + dt / 0.45);
    lights.step(dt); if (!reduced) stepSnow(flakes, dt);
    const tgt = press ? 1 : (hover ? 0.55 : 0); bulgeV += (-260 * (bulge - tgt) - 16 * bulgeV) * dt; bulge += bulgeV * dt;
    const pp = press || hover; if (pp) { bx = lerp(bx, pp.px, 0.4); by = lerp(by, pp.py, 0.4); }
    leanV += (-120 * (lean - drive) - 9 * leanV) * dt; lean += leanV * dt;
    const live = phase === 'ready' && patchIn >= 1;
    for (const h of stack) {
      if (h.look.hat.print) { h.landed = true; continue; }
      if (!h.landed && live) {
        if (h.delay > 0) h.delay -= dt;
        else {
          h.vy += 4200 * dt; h.dy += h.vy * dt;
          if (h.dy >= 0) {
            h.dy = 0;
            if (!h.hit) {
              h.hit = true; h.sqv += 9; leanV += (Math.random() - 0.5) * 2.4; sfx.thock(); buzz(12);
              const q = slots()[stack.indexOf(h)]; if (q) burst(parts, q.x, q.y - q.w * 0.3, hatColors(h.look.hat.spec, P.palette.xmas), 8, true);
            }
            if (h.vy > 700 && !h.bounced) { h.bounced = true; h.vy = -h.vy * 0.22; } else { h.landed = true; h.vy = 0; }
          }
        }
      }
      h.thv += (-150 * (h.th - h.tilt0) - 11 * h.thv) * dt; h.th += h.thv * dt; h.sqv += (-320 * h.sq - 15 * h.sqv) * dt; h.sq += h.sqv * dt;
      swapStep(h.look, dt); stepGlint(h, dt);
    }
    parts = stepParticles(parts, dt); stepRings(dt);
    if (opening && live) stepOpening(opening, dt);
    if (queued && canOffer()) { const q = queued; queued = null; startOffer(q); }
    if (knitQueued && canOffer()) { const k = knitQueued; knitQueued = null; beginKnitting(k.hat); }
    const f = fly; if (!f) return;
    if (f.prog < 1) {
      const before = Math.floor(f.prog * 16); f.prog = Math.min(1, f.prog + dt / 0.95); if (Math.floor(f.prog * 16) !== before) sfx.tick();
      if (f.prog >= 1) { f.pop = 0; sfx.pop(); if (f.onPad || f.held) setHint('hint.fling'); f.look.fineAt = t + SWAP_DELAY; }
      if (f.onPad || f.held) return;              // a re-knitting hat that was let go keeps flying while it knits
    }
    if (f.pop < 1) f.pop = Math.min(1, f.pop + dt / 0.35);
    swapStep(f.look, dt, f);
    if (f.held) return;
    if (f.onPad) { const k = 1 - Math.pow(0.001, dt); f.x = lerp(f.x, pad.x, k); f.y = lerp(f.y, pad.y + 12, k); f.rot = lerp(f.rot, Math.sin(t * 3) * 0.05, 0.2); return; }
    const tg = target(), res = stepFlight(f, tg, dt, clamp(misses * 0.5, 0, 1.5), { w: W, h: H });
    if (res === 'landed') land(f, tg); else if (res === 'missed') miss(f);
  }
  function land(f: Fly, tg: Slot): void {
    const L = f.look;
    stack.push({ look: L, dy: 0, vy: 0, th: clamp(f.rot, -0.5, 0.5), thv: f.vx * 0.004, sq: 0, sqv: 10 + Math.min(8, f.vy / 260), tilt0: (stack.length % 2 ? -1 : 1) * 0.07, landed: true, hit: true, bounced: false, delay: 0, glint: newGlint() });
    fly = null; leanV += clamp(f.vx * 0.006, -4, 4); if (!reduced) shake = 9; flow = nextFlow(flow, 'land'); lights.chase = 0;
    burst(parts, tg.x, tg.y - tg.w * 0.3, hatColors(L.hat.spec, P.palette.xmas), 40, true); sfx.thock(); sfx.jingle(); sfx.chime(); buzz([18, 40, 18]); setHint('hint.landed');
    clearSign(); signLook = L; signTimer = setTimeout(() => { signTimer = null; signLook = null; o.onLanded(L.hat); }, SIGN_DELAY);
  }
  function miss(f: Fly): void {
    misses++; sfx.miss(); f.onPad = true; f.vx = f.vy = f.vr = 0; f.x = pad.x; f.y = H + 80; f.rot = 0;
    setHint(misses >= 2 ? 'hint.miss2' : 'hint.miss');
  }

  /* ---------- pointer ---------- */
  function pt(e: PointerEvent): Pt { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() }; }
  const hatCentre = (q: Slot): { x: number; y: number } => ({ x: q.x + Math.sin(q.a) * q.w * 0.38, y: q.y - Math.cos(q.a) * q.w * 0.38 });
  function hatAt(p: Pt): Worn | null {
    const sl = slots();
    for (let i = stack.length - 1; i >= 0; i--) {
      const q = sl[i], c = hatCentre(q);
      if (Math.hypot(p.x - c.x, p.y - c.y) < q.w * 0.46) return stack[i];
    }
    return null;
  }
  /*
   * One pointer at a time: a second finger is ignored until the first one lifts or is cancelled. A recorded pointer that
   * has been silent for longer than STALE_POINTER_MS AND is provably gone (the canvas no longer has its capture, or
   * this press reuses its pointerId) lost its pointerup somewhere: it is cancelled and the new press wins, so input can
   * never freeze until a reload. A finger still holding the hat keeps the capture, so a second finger never takes over
   * however long the first one stays still.
   */
  function onDown(e: PointerEvent): void {
    if (paused) return;
    if (pointer !== null) {
      if (performance.now() - pointerAt <= STALE_POINTER_MS) return;
      if (e.pointerId !== pointer && hasCapture(pointer)) return;
      cancelPointer();
    }
    pointer = e.pointerId; pointerAt = performance.now(); sfx.unlock(); const p = pt(e), f = fly;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    if (flow === 'aim' && f && f.prog >= 1 && Math.hypot(p.x - f.x, p.y - (f.y - f.size * 0.3)) < f.size * 0.95) {
      f.held = true; f.onPad = false; f.off = { x: f.x - p.x, y: f.y - p.y }; f.trail = [p]; f.vx = f.vy = 0; buzz(6); return;
    }
    const bi = lights.at(p);
    if (bi >= 0) { sfx.note(lights.tap(bi)); buzz(6); return; }
    press = { x: p.x, px: p.x, py: p.y, moved: false }; bx = p.x; by = p.y;
  }
  function hasCapture(id: number): boolean {
    try { return canvas.hasPointerCapture(id); } catch { return false; }
  }
  function onMove(e: PointerEvent): void {
    if (paused || (pointer !== null && e.pointerId !== pointer)) return;
    if (pointer !== null) pointerAt = performance.now();
    const p = pt(e), f = fly;
    if (f && f.held) {
      const nx = p.x + f.off.x, ny = p.y + f.off.y; f.rot = lerp(f.rot, clamp((nx - f.x) * 0.03, -0.5, 0.5), 0.3); f.x = nx; f.y = ny;
      f.trail.push(p); if (f.trail.length > 8) f.trail.shift(); return;
    }
    if (press) { const dx = p.x - press.x; if (Math.abs(dx) > 6) press.moved = true; press.px = p.x; press.py = p.y; drive = clamp(dx * 0.0022, -0.28, 0.28); return; }
    if (e.pointerType === 'mouse') { if (!hover) { bx = p.x; by = p.y; } hover = { px: p.x, py: p.y }; }
  }
  function onUp(e: PointerEvent): void {
    if (e.pointerId !== pointer) return;
    pointer = null; const p = pt(e), f = fly;
    if (f && f.held) {
      f.held = false; const tg = target();
      if (dropLands(f, tg, f.size)) { f.vx = 0; f.vy = 300; land(f, tg); return; }   // dropped straight onto the head
      const v = launch(flingVelocity(f.trail, p), f, tg);
      if (!v) { f.onPad = true; setHint('hint.tooSlow'); return; }
      f.vx = v.vx; f.vy = v.vy; f.vr = f.vx * 0.006; sfx.whoosh(); setHint(''); return;
    }
    if (press) {
      if (!press.moved && patchIn >= 1) {
        const hit = flow !== 'aim' ? hatAt(p) : null;
        if (hit) { sfx.pop(); o.onHatTap(hit.look.hat); }
        else if (Math.abs(p.x - acx) < size / 2 && Math.abs(p.y - acy) < size / 2) { leanV += (p.x < acx ? 1 : -1) * 3.2; for (const h of stack) h.sqv += 3; sfx.boing(); buzz(8); }
        else sfx.pop();
      }
      drive = 0; press = null;
    }
  }
  /** pointercancel, or capture lost without a pointerup: abort. A held hat goes back to the pad; no fling, landing, tap or hint. */
  function onCancel(e: PointerEvent): void {
    if (e.pointerId !== pointer) return;
    cancelPointer();
  }
  function cancelPointer(): void {
    pointer = null; const f = fly;
    if (f && f.held) { f.held = false; f.onPad = true; f.vx = f.vy = f.vr = 0; }
    if (press) { drive = 0; press = null; }
  }
  function onLeave(): void { hover = null; }

  /* ---------- loop ---------- */
  function frame(now: number): void {
    raf = 0; if (dead || paused) return;
    if (last >= 0 && now - last < IDLE_FRAME_MS && !busy()) { raf = requestAnimationFrame(frame); return; }   // idle: every other frame
    const dt = last < 0 ? 0.016 : clamp((now - last) / 1000 || 0.016, 0, 0.035); last = now; t += dt;
    step(dt); if (dead) return; draw(); draws++;
    raf = requestAnimationFrame(frame);
  }
  /** Start the loop if it should run (visible, not paused); the first frame after a stop takes a short fixed step. */
  function wake(): void { if (!raf && !dead && !paused && !document.hidden) { last = -1; raf = requestAnimationFrame(frame); } }
  function onVisibility(): void {
    if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; }
    else wake();
  }

  /** A worn hat leaves the head from slot `q`: a small burst there; a pending landing report or the offer it was is dropped. */
  function leave(gone: Worn, q: Slot | undefined): void {
    if (q) burst(parts, q.x, q.y - q.w * 0.3, hatColors(gone.look.hat.spec, P.palette.xmas), 14, true);
    if (signLook === gone.look) clearSign();
    if (offered === gone.look) { offered = null; if (flow === 'landed') { flow = nextFlow(flow, 'cancel'); if (phase === 'ready') setHint('hint.view'); } }
  }

  const listeners: [string, (e: PointerEvent) => void][] = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onCancel], ['lostpointercapture', onCancel], ['pointerleave', onLeave]];
  for (const [type, fn] of listeners) canvas.addEventListener(type, fn as EventListener);
  document.addEventListener('visibilitychange', onVisibility);
  const offTap = onAnyTap(document, () => sfx.unlock());
  layout(); applyPage(o.page, o.hats.map(h => makeLook(h, false)));
  wake();

  const api: Stage = {
    resize(lb: number, dock?: number): void {
      if (dead) return;
      labelBottom = lb;
      const r = canvas.getBoundingClientRect(), d = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      const dockMoved = dock !== undefined && dock !== dockTop;
      if (dock !== undefined) dockTop = dock;
      if (Math.max(1, r.width) === W && Math.max(1, r.height) === H && d === dpr) {
        if (dockMoved) { placePad(); if (paused) draw(); }   // only the dock moved: the box and a hat on the pad follow
        return;
      }
      layout();
      if (pending) { const n = pending; pending = null; applyPage(n.page, n.looks); }
      buildFabric(true);
      if (phase !== 'ready') becomeReady();
      if (paused) draw();                            // resizing cleared the canvas: keep a frame on screen
    },
    setHomeName(name) {
      if (dead) return;
      if (pending) { pending.page = { ...pending.page, name }; return; }
      if (!P.home || P.name === name) return;
      P = { ...P, name };
      const rows = fab.knitted;
      buildFabric(phase === 'ready');
      if (phase === 'knit') fab.setKnitted(rows);
      if (paused) draw();
    },
    setFit(fit) {
      if (dead) return;
      if (pending) pending.page = { ...pending.page, fit };
      P = { ...P, fit };
      pose = fit ? normalizeFit(fit) : defaultFit(P.anchor);
    },
    setPage(page: StagePage, hats: StageHat[]): void {
      if (dead) return;
      clearSign(); queued = null; knitQueued = null; fly = null; opening = null; rings = []; flow = nextFlow(flow, 'setPage'); readyPending = false;
      const looks = hats.map(h => makeLook(h, false));
      // A photo swap should feel like flipping between prints. Keep the existing
      // knitted background and lights when only the example has changed.
      if (P.home && page.home && page.palette === P.palette && page.name === P.name && phase === 'ready') {
        P = page;
        pose = page.fit ? normalizeFit(page.fit) : defaultFit(page.anchor);
        stack = looks.map(look => ({ look, dy: 0, vy: 0, th: 0, thv: 0, sq: 0, sqv: 0, tilt0: 0,
          landed: true, hit: true, bounced: false, delay: 0, glint: newGlint() }));
        return;
      }
      if (reduced) { applyPage(page, looks); return; }
      pending = { page, looks };
      if (phase !== 'unravel') { phase = 'unravel'; setHint('hint.unravel'); if (!paused) sfx.whoosh(); }
    },
    offerHat(hat: StageHat): void {
      if (dead) return;
      flushSign(); opening = null; knitQueued = null;
      if (canOffer()) { queued = null; startOffer(hat); } else queued = hat;   // not ready yet: starts once the sweater is ready
    },
    landOffer(): boolean {
      if (dead || !fly || flow !== 'aim') return false;
      cancelPointer();
      land(fly, target());
      return true;
    },
    cancelOffer(): void {
      if (dead || (flow === 'view' && !queued && !knitQueued)) return;
      const showing = flow !== 'view' || !!knitQueued;
      if (opening || flow === 'aim') { parts.length = 0; rings = []; shake = 0; }   // no stray burst once the box is put away
      flushSign(); queued = null; knitQueued = null; fly = null; offered = null; opening = null; flow = nextFlow(flow, 'cancel');
      if (showing) setHint('');
    },
    startKnitting(): void {
      if (dead) return;
      flushSign(); queued = null;
      if (canOffer()) { knitQueued = null; beginKnitting(null); }
      else { knitQueued = { hat: null }; setHint('hint.opening'); }   // the sweater is not ready yet: the box comes once it is
    },
    reveal(hat: StageHat): void {
      if (dead) return;
      if (knitQueued) { knitQueued.hat = hat; return; }
      const op = opening;
      if (!op || op.lid >= 0) { api.offerHat(hat); return; }
      op.look = makeLook(hat, false); op.waited = 0;
    },
    setPaused(p: boolean): void {
      if (dead || p === paused) return;
      paused = p;
      if (p) { if (raf) cancelAnimationFrame(raf); raf = 0; cancelPointer(); hover = null; }
      else wake();
    },
    removeHat(id: string): void {
      if (dead) return;
      const i = stack.findIndex(h => h.look.hat.id === id); if (i < 0) return;
      const before = slots(), gone = stack[i];
      leave(gone, before[i]);
      if (!paused) { sfx.pop(); buzz(8); }                           // a stage sound: only play() sounds while paused
      stack.splice(i, 1);
      if (reduced) return;
      const after = slots();                                         // the hats above drop into their new slots
      for (let j = i; j < stack.length; j++) {
        const h = stack[j], from = before[j + 1], to = after[j]; if (!from || !to) continue;
        h.dy += from.y - to.y; h.vy = 0; h.delay = 0; h.landed = false; h.bounced = false; h.sqv += 2;
      }
    },
    wear(hats: StageHat[]): void {
      if (dead) return;
      const list = hats.filter((h, i) => hats.findIndex(x => x.id === h.id) === i);
      if (pending) { pending.looks = list.map(h => makeLook(h, false)); return; }   // the page is being re-knitted: it comes up wearing these
      const plan = planWear(stack.map(h => h.look.hat.id), list.map(h => h.id));
      if (!plan.gone.length && plan.order.every((j, i) => j === i)) return;           // already worn as asked
      const before = slots();
      if (!list[0]?.print && !stack[0]?.look.hat.print) {
        stack.forEach((h, i) => { if (plan.gone.includes(h.look.hat.id)) leave(h, before[i]); });
        if (plan.gone.length && !paused) { sfx.pop(); buzz(8); }
      }
      let fresh = 0;
      const old = stack;
      stack = plan.order.map((j, i): Worn => j !== null ? old[j] : {
        look: makeLook(list[i], false), dy: reduced ? 0 : -H, vy: 0, th: 0, thv: 0, sq: 0, sqv: 0, tilt0: i ? -0.07 : 0,
        landed: reduced, hit: reduced, bounced: false, delay: 0.1 + fresh++ * 0.3, glint: newGlint(),
      });
      if (reduced) return;
      const after = slots();                                         // kept hats fall from where they were into their new slots
      stack.forEach((h, i) => {
        const j = plan.order[i], from = j === null ? undefined : before[j], to = after[i];
        if (!from || !to || from.y >= to.y - 0.5) return;
        h.dy += from.y - to.y; h.vy = 0; h.delay = 0; h.landed = false; h.bounced = false; h.sqv += 2;
      });
    },
    play(name: 'whoosh' | 'shimmer'): void { if (!dead) sfx[name](); },
    setMuted(m: boolean): void { if (!dead) sfx.muted = m; },
    debug(): StageDebug {
      const f = fly, tg = f ? target() : null;
      return {
        fabric: phase, flow, stack: stack.filter(h => h.landed).length,
        fly: f ? { x: f.x, y: f.y - f.size * 0.3, size: f.size, onPad: f.onPad && !f.held && f.prog >= 1 } : null,
        target: tg ? { x: tg.x, y: tg.y, w: tg.w } : null,
        lights: lights.centres(),
        worn: (() => { const sl = slots(); return stack.flatMap((h, i) => (h.landed && sl[i] ? [hatCentre(sl[i])] : [])); })(),
        knitting: !!knitQueued || (!!opening && opening.lid < 0), paused, draws, band: nameBand,
      };
    },
    destroy(): void {
      if (dead) return; dead = true;
      if (raf) cancelAnimationFrame(raf); raf = 0; clearSign(); fab.release();
      for (const [type, fn] of listeners) canvas.removeEventListener(type, fn as EventListener);
      document.removeEventListener('visibilitychange', onVisibility);
      offTap();
      sfx.close();
      for (const im of images) im.src = ''; images.clear();
      canvas.style.touchAction = prevTouch;
    },
  };
  return api;
}
