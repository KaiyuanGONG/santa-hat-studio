import { PAGE_MAX_GIFTS } from '@/shared/limits';
import { mainGift } from '@/shared/display';
// Share cards (spec-2 §6): a 1080×1440 poster with the hatted avatar, a line of text and a QR code to the page,
// drawn in the browser. The layout maths and the template choice are pure; drawing needs a canvas.
import { aborted, canvas, loadImage, prepareAvatar, release, SOLID, toPng, type AvatarRenderer } from '@/lib/exportImage';
import { displayFontRegistered } from '@/lib/displayFont';
import { BODY_STACK, DISPLAY_FACE, DISPLAY_FALLBACK_STACK, DISPLAY_STACK } from '@/lib/fonts';
import { hatCounts, hatTitle, type Translate } from '@/lib/labels';
import { plainPageUrl } from '@/lib/ownership';
import { qrMatrix } from '@/lib/qr';
import { fitLines, ellipsize, type FitTry, type Fitted, type Measure } from '@/lib/textFit';
import { drawSkin, type Skin } from '@/shared/hats/render';
import { RARITIES, rarityRank, type Rarity } from '@/shared/rarity';
import { pageScore, tierCounts } from '@/shared/score';
import type { Palette, PublicHat, PublicPage } from '@/shared/types';
import { createFabric, designCells } from '@/sweater/fabric';
import { rrect } from '@/sweater/gift';
import { RAINBOW, TIER_COLOR } from '@/sweater/particles';
import { drawPatchFrame, PATCH_UNIT_SIDE, patchEdge, patchRadius, patchSnow } from '@/sweater/patch';

export type CardTemplate = 'ask' | 'show' | 'opened';
export const CARD_W = 1080;
export const CARD_H = 1440;
/** The centre square a feed crops the card to: everything that matters except the QR panel lies inside it. */
export const CARD_CROP = { top: (CARD_H - CARD_W) / 2, bottom: (CARD_H + CARD_W) / 2 };
/** The QR code's side (without its quiet zone) is at least this many px; the quiet zone is QR_QUIET modules wide. */
export const QR_MIN = 260;
export const QR_QUIET = 4;
/** The panel's stitched border: its inner edge, this far in from the panel's edge. */
export const QR_BORDER = 13.5;
/** How long the card waits for the display font before it falls back to the system font. */
const FONT_LIMIT_MS = 3000;
/** The avatar is laid out at this size, then drawn at the card's. */
const CARD_AVATAR = 720;
/** The top of the card's content (the knitted border stripes run above it). */
export const CONTENT_TOP = CARD_CROP.top + 12;

/** The QR modules of a card for `url`: always the plain page URL (plainPageUrl: no fragment, no query). */
export const cardQr = (url: string): boolean[][] => qrMatrix(plainPageUrl(url));
/** The site's host, in small type under the QR code ('' when `url` is not a URL). */
export function cardHost(url: string): string {
  try { return new URL(url).host; } catch { return ''; }
}

/** Where the QR code sits on the card for a code of `modules` modules: the cream panel, the code and its module size. */
export function qrPanel(modules: number): { x: number; y: number; w: number; h: number; qx: number; qy: number; m: number; side: number } {
  // The stitched border (12 px in, 3 px wide) stays out of the quiet zone.
  const m = Math.ceil(QR_MIN / modules), side = m * modules, pad = QR_QUIET * m + QR_BORDER + 2;
  const h = side + 2 * pad, x = 40, y = CARD_H - 20 - h;
  return { x, y, w: CARD_W - 80, h, qx: x + pad, qy: y + pad, m, side };
}

export interface ShareChoice {
  /** The templates offered, in the order ask, show, opened. */
  templates: CardTemplate[];
  /** The template chosen when the sheet opens. */
  initial: CardTemplate;
  /** The hat the `opened` card shows (the friend's own; for the owner, the rarest friend hat, newest first). */
  hat: PublicHat | null;
}

/**
 * Which templates the share sheet offers. The owner: ask and show, and opened with their rarest friend hat when they
 * have one; ask first until a friend has given, then show. A friend (from the done sheet, with the hat they gave):
 * show and opened, never ask; opened first when their hat is SR or better.
 */
export function shareChoice(page: Pick<PublicPage, 'gifts' | 'giftCount'>, viewer: { who: 'owner' } | { who: 'friend'; hat: PublicHat }): ShareChoice {
  if (viewer.who === 'friend') {
    return { templates: ['show', 'opened'], initial: rarityRank(viewer.hat.rarity) >= rarityRank('SR') ? 'opened' : 'show', hat: viewer.hat };
  }
  const friends = page.gifts.filter(g => !g.self);
  const best = friends.reduce<typeof friends[number] | null>((b, g) => {
    if (!b) return g;
    const d = rarityRank(g.hat.rarity) - rarityRank(b.hat.rarity);
    return d > 0 || (d === 0 && g.createdAt > b.createdAt) ? g : b;
  }, null);
  const full = page.giftCount >= PAGE_MAX_GIFTS;
  const templates: CardTemplate[] = full ? ['show'] : ['ask', 'show'];
  if (best) templates.push('opened');
  return { templates, initial: full || best ? 'show' : 'ask', hat: best?.hat ?? null };
}

/* ----- drawing ----- */

/**
 * Waits for the display font (its registration, then the subsets `sample` needs), at most FONT_LIMIT_MS, and answers the stack every card of
 * this session draws with: the display face when it is there by then, else the system font, so the cards in one sheet
 * never mix the two (a face arriving later is not used).
 */
async function displayStack(sample: string): Promise<string> {
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
  if (!fonts || typeof fonts.load !== 'function') return DISPLAY_FALLBACK_STACK;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // The face's @font-face rules arrive after hydration (lib/displayFont.ts): until they are registered fonts.load
    // would answer at once with nothing, so it is asked only once they are, all within the same limit.
    await Promise.race([
      displayFontRegistered().then(() => fonts.load(`400 64px ${DISPLAY_FACE}`, sample)).catch(() => []),
      new Promise<void>(r => { timer = setTimeout(r, FONT_LIMIT_MS); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  try { return fonts.check(`400 64px ${DISPLAY_FACE}`, sample) ? DISPLAY_STACK : DISPLAY_FALLBACK_STACK; } catch { return DISPLAY_FALLBACK_STACK; }
}

/** Where a hat's pixels reach around its cuff point, in cuff widths (left and top negative). */
interface HatBox { l: number; t: number; r: number; b: number }
function measureSkin(skin: Skin): HatBox {
  const u = 200, { c, g } = canvas(u * 3.2, u * 3);
  try {
    const ox = u * 1.6, oy = u * 2.2;
    drawSkin(g, skin, ox, oy, u);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let l = c.width, t = c.height, r = -1, b = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3]! < SOLID) continue;
      if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
    }
    if (r < 0) return { l: -0.6, t: -1.2, r: 0.6, b: 0.15 };
    return { l: (l - ox) / u, t: (t - oy) / u, r: (r + 1 - ox) / u, b: (b + 1 - oy) / u };
  } finally {
    release(c);
  }
}

export interface ShareCardInput {
  page: PublicPage;
  /** The page's URL (the QR code carries plainPageUrl of it). */
  url: string;
  /** The hat the `opened` template shows. */
  hat?: PublicHat | null;
  t: Translate;
  /** Who makes the card: the owner (their own words) or a friend (about the owner). Owner when omitted. */
  who?: 'owner' | 'friend';
}

/** A prepared card: everything loaded; png() draws one template (at `scale` of CARD_W×CARD_H); release() lets go of it all. */
export interface ShareCardMaker {
  png(template: CardTemplate, scale?: number): Promise<Blob>;
  release(): void;
}

/** The tiers on the page, rarest first, with how many of each ('SR 1 顶 · N 2 顶'); '' when no friend has given. */
function tierLine(page: PublicPage, t: Translate): string {
  const counts = tierCounts(page.gifts);
  return [...RARITIES].reverse().filter(r => counts[r] > 0).map(r => t('gallery.tierCount', { tier: r, n: counts[r] })).join(' · ');
}

/** Every string a card can show, in the viewer's language. */
function cardTexts(o: ShareCardInput, hat: PublicHat | null) {
  const { page, t } = o, friend = o.who === 'friend', name = page.name;
  const score = pageScore(page.gifts);
  const summary = hatCounts(page.gifts.filter(g => !g.self).length, page.gifts.length, t);
  return {
    name, score,
    ask: t('card.ask'),
    show: summary,
    opened: hat ? (friend ? t('card.opened', { name, tier: hat.rarity }) : t('card.got', { tier: hat.rarity })) : '',
    hatName: hat ? hatTitle(hat, t) : '',
    tierName: hat ? t(`tier.${hat.rarity}`) : '',
    tiers: score > 0 ? tierLine(page, t) : '',
    scoreText: t('gallery.score', { score }),
    scan: t(friend || page.giftCount >= PAGE_MAX_GIFTS ? 'card.scanFull' : 'card.scan'),
    host: cardHost(o.url),
  };
}

/**
 * Loads what a card needs (the avatar and worn hats, the opened hat's picture, the display font) once, for any number
 * of templates and sizes. An avatar that does not load rejects; a hat picture that does not load is drawn knitted.
 */
export async function prepareShareCard(o: ShareCardInput, signal?: AbortSignal): Promise<ShareCardMaker> {
  const { page } = o, hat = o.hat ?? null, palette = page.palette;
  // A friend shares the gift they just sent, even when the owner has pinned a different hat.
  const selected = o.who === 'friend' && hat ? hat : mainGift(page)?.hat;
  const worn = selected ? [selected] : [];
  const tx = cardTexts(o, hat);
  const [avatar, hatImg, display] = await Promise.all([
    prepareAvatar({ avatarUrl: page.avatarUrl, anchor: page.anchor, hats: worn, fit: page.display?.fit ?? null, size: CARD_AVATAR }, signal),
    hat?.image ? loadImage(hat.image.url, signal).catch(() => null) : Promise.resolve(null),
    displayStack([tx.name, tx.ask, tx.show, tx.opened, tx.scan, ...RARITIES].join('')),
  ]);
  let skin: Skin | null, hatBox: HatBox | null, qr: boolean[][], meter: ReturnType<typeof canvas>;
  try {
    if (signal?.aborted) throw aborted();
    skin = !hat ? null : hatImg && hat.image
      ? { spec: hat.spec, img: hatImg, meta: { w: hat.image.w, h: hat.image.h, ax: hat.image.ax, ay: hat.image.ay, bw: hat.image.bw }, mix: 1 }
      : { spec: hat.spec, img: null, meta: null, mix: 0 };
    hatBox = skin ? measureSkin(skin) : null;
    qr = cardQr(o.url);
    meter = canvas(1, 1, false);
  } catch (e) {
    avatar.release();                                // setup failed after the pictures loaded: nothing is kept
    throw e;
  }
  // The knitted background: the page's stitch size relative to the width (44 across), border stripes at the top,
  // snowflakes. Only the stitch pattern is kept; the fabric's canvas is made for each picture and let go after it.
  const sw = CARD_W / 44, sh = sw * 0.845, cols = Math.ceil(CARD_W / sw) + 1, rows = Math.ceil(CARD_H / sh) + 1;
  const grid = { sw, sh, cols, rows, n0: 4, n1: 4 };
  const cells = designCells({ cols, rows, n0: 4, n1: 4, d0: -1, nameMask: () => false });
  let live = true;

  return {
    async png(template, scale = 1) {
      if (!live) throw new Error('released');
      const fabric = createFabric({ width: CARD_W, height: CARD_H, palette, grid, cells, dpr: scale });
      const { c, g } = canvas(Math.round(CARD_W * scale), Math.round(CARD_H * scale), false);
      try {
        fabric.setKnitted(rows);
        g.scale(scale, scale);
        drawCard({ g, s: scale, template, palette, tx, avatar, skin, hatBox, hat, qr, fabric, mg: meter.g, display });
        fabric.release();
        return await toPng(c);
      } finally {
        fabric.release();
        release(c);
      }
    },
    release() {
      if (!live) return;
      live = false;
      avatar.release(); release(meter.c);
      skin = null;
    },
  };
}

/** One card: prepareShareCard, one template at full size, then everything is let go. */
export async function renderShareCard(o: ShareCardInput & { template: CardTemplate }): Promise<Blob> {
  const maker = await prepareShareCard(o);
  try { return await maker.png(o.template); } finally { maker.release(); }
}

interface CardScene {
  g: CanvasRenderingContext2D;
  /** Device px per card px (shadows are not scaled by the transform). */
  s: number;
  template: CardTemplate;
  palette: Palette;
  tx: ReturnType<typeof cardTexts>;
  avatar: AvatarRenderer;
  skin: Skin | null; hatBox: HatBox | null; hat: PublicHat | null;
  qr: boolean[][];
  fabric: ReturnType<typeof createFabric>;
  mg: CanvasRenderingContext2D;
  /** The display font stack of this session (see displayStack). */
  display: string;
}

/** The CSS font for `px`: the session's display stack, or the body stack. */
const font = (sc: CardScene, px: number, display: boolean, weight = 400) => `${weight} ${px}px ${display ? sc.display : BODY_STACK}`;
function measurer(sc: CardScene, display: boolean, weight = 400): Measure {
  return (text, px) => { sc.mg.font = font(sc, px, display, weight); return sc.mg.measureText(text).width; };
}
function shadow(sc: CardScene, colour: string, blur: number, dy: number): void {
  sc.g.shadowColor = colour; sc.g.shadowBlur = blur * sc.s; sc.g.shadowOffsetX = 0; sc.g.shadowOffsetY = dy * sc.s;
}

/** Big lettering on the knit: cream, with a dark outline and a drop shadow so it reads on any palette and as a thumbnail. */
function lettering(sc: CardScene, f: Fitted, cx: number, top: number, colour = sc.palette.cream): number {
  const { g } = sc, lh = f.px * LINE;
  g.save();
  g.font = font(sc, f.px, true); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  f.lines.forEach((line, i) => {
    const y = top + lh * (i + 0.5);
    shadow(sc, 'rgba(0,0,0,.35)', 0, f.px * 0.07);
    g.strokeStyle = outlineOf(sc.palette.bgDeep); g.lineWidth = f.px * 0.16; g.strokeText(line, cx, y);
    g.shadowColor = 'transparent';
    g.fillStyle = colour; g.fillText(line, cx, y);
  });
  g.restore();
  return lh * f.lines.length;
}
/** The outline colour: the palette's deep shade, darker still. */
const outlineOf = (hex: string): string => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#1a1a1a';
  const n = parseInt(m[1]!, 16), k = 0.55;
  return `rgb(${Math.round(((n >> 16) & 255) * k)},${Math.round(((n >> 8) & 255) * k)},${Math.round((n & 255) * k)})`;
};

/** A cream paper tag with a stitched edge and the name on it, centred at (cx, cy); returns its height. */
function nameTag(sc: CardScene, cx: number, cy: number, maxW: number): number {
  const { g, palette } = sc, padX = 44;
  const f = fitLines(measurer(sc, true), sc.tx.name, maxW - 2 * padX, [{ lines: 1, px: 60, minPx: 34 }]);
  const w = Math.min(maxW, measurer(sc, true)(f.lines[0] ?? '', f.px) + 2 * padX), h = TAG_H;
  g.save();
  g.translate(cx, cy); g.rotate(-0.025);
  shadow(sc, 'rgba(0,0,0,.35)', 18, 7);
  g.fillStyle = palette.cream; rrect(g, -w / 2, -h / 2, w, h, 16); g.fill();
  g.shadowColor = 'transparent';
  g.strokeStyle = palette.xmas; g.lineWidth = 3.5; g.setLineDash([13, 9]); rrect(g, -w / 2 + 9, -h / 2 + 9, w - 18, h - 18, 10); g.stroke(); g.setLineDash([]);
  g.fillStyle = palette.ink; g.font = font(sc, f.px, true); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(f.lines[0] ?? '', 0, 3);
  g.restore();
  return h;
}

/** The score and tier counts on a dark pill, centred at (cx, top); returns its height. */
function countsPill(sc: CardScene, text: string, cx: number, top: number): number {
  const { g } = sc, h = COUNTS_H, m = measurer(sc, false, 700);
  const f = fitLines(m, text, CARD_W - 240, [{ lines: 1, px: 38, minPx: 24 }]), w = m(f.lines[0] ?? '', f.px) + 64;
  g.save();
  g.fillStyle = 'rgba(0,0,0,.32)'; rrect(g, cx - w / 2, top, w, h, h / 2); g.fill();
  g.fillStyle = sc.palette.cream; g.font = font(sc, f.px, false, 700); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(f.lines[0] ?? '', cx, top + h / 2 + 1);
  g.restore();
  return h;
}

/** The avatar patch exactly as on the page (patch.ts), its pixel sizes scaled to `side`, then the worn hats on it. */
function patch(sc: CardScene, x: number, y: number, side: number): void {
  const k = side / PATCH_UNIT_SIDE;
  sc.g.save();
  drawPatchFrame(sc.g, x, y, side, sc.palette, k, k * sc.s);
  sc.g.restore();
  sc.avatar.drawOn(sc.g, x, y, side, { radius: patchRadius(side), shadow: 8 * k * sc.s });
}
/** The patch's frame reaches this far below the avatar square, and its snow this far above it, as fractions of its side. */
const PATCH_EDGE = patchEdge(1 / PATCH_UNIT_SIDE);
const PATCH_SNOW = patchSnow(1 / PATCH_UNIT_SIDE);

/** Rays and a glow in the tier's colour behind the opened hat (SSR: every colour of the rainbow). */
function burst(sc: CardScene, cx: number, cy: number, radius: number, rarity: Rarity): void {
  const { g } = sc, colours = rarity === 'SSR' ? RAINBOW : [TIER_COLOR[rarity]], rays = 20;
  const alpha = (hex: string, a: number) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  g.save();
  for (let i = 0; i < rays; i++) {
    const a0 = (i / rays) * Math.PI * 2 - Math.PI / 2, a1 = a0 + (Math.PI / rays) * 0.9, col = colours[i % colours.length]!;
    const grad = g.createRadialGradient(cx, cy, radius * 0.15, cx, cy, radius * 1.25);
    grad.addColorStop(0, alpha(col, rarity === 'N' ? 0.35 : 0.85)); grad.addColorStop(0.6, alpha(col, rarity === 'N' ? 0.12 : 0.4)); grad.addColorStop(1, alpha(col, 0));
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, radius * 1.25, a0, a1); g.closePath(); g.fill();
  }
  const glow = g.createRadialGradient(cx, cy, 0, cx, cy, radius);
  const core = colours[0]!;
  glow.addColorStop(0, rarity === 'SSR' ? 'rgba(255,255,255,.85)' : alpha(core, 0.9));
  glow.addColorStop(0.45, alpha(core, rarity === 'N' ? 0.25 : 0.45)); glow.addColorStop(1, alpha(core, 0));
  g.fillStyle = glow; g.beginPath(); g.arc(cx, cy, radius, 0, Math.PI * 2); g.fill();
  g.restore();
}

/** The tier badge (its code large on the tier's colour) and the tier's name with the hat's, under it; returns the height. */
function tierBadge(sc: CardScene, rarity: Rarity, cx: number, top: number, maxW: number): number {
  const { g, tx } = sc, h = 92, px = 66, m = measurer(sc, true);
  const w = m(rarity, px) + 72;
  g.save();
  shadow(sc, 'rgba(0,0,0,.4)', 16, 6);
  let fill: string | CanvasGradient = TIER_COLOR[rarity === 'SSR' ? 'SR' : rarity];
  if (rarity === 'SSR') { const lg = g.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0); RAINBOW.forEach((c, i) => lg.addColorStop(i / (RAINBOW.length - 1), c)); fill = lg; }
  g.fillStyle = fill; rrect(g, cx - w / 2, top, w, h, h / 2); g.fill();
  g.shadowColor = 'transparent';
  g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 4; rrect(g, cx - w / 2 + 6, top + 6, w - 12, h - 12, h / 2 - 6); g.stroke();
  const dark = rarity === 'N' || rarity === 'UR';
  g.font = font(sc, px, true); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  if (!dark) { g.strokeStyle = 'rgba(40,20,70,.55)'; g.lineWidth = 8; g.strokeText(rarity, cx, top + h / 2 + 2); }
  g.fillStyle = dark ? '#3d2600' : '#fff'; g.fillText(rarity, cx, top + h / 2 + 2);
  g.restore();
  const sub = [tx.tierName !== rarity ? tx.tierName : '', tx.hatName].filter(Boolean).join(' · ');
  if (!sub) return h;
  const f = fitLines(measurer(sc, false, 700), sub, maxW, [{ lines: 1, px: 36, minPx: 24 }]);
  g.save();
  g.font = font(sc, f.px, false, 700); g.textAlign = 'center'; g.textBaseline = 'middle';
  shadow(sc, 'rgba(0,0,0,.45)', 6, 3); g.fillStyle = sc.palette.cream; g.fillText(f.lines[0] ?? '', cx, top + h + 16 + f.px * 0.6);
  g.restore();
  return h + 16 + f.px * 1.2;
}

/** The cream paper panel at the bottom: the QR code, the line to scan it and the site's host. */
function qrBlock(sc: CardScene): number {
  const { g, palette, qr } = sc, p = qrPanel(qr.length);
  g.save();
  shadow(sc, 'rgba(0,0,0,.38)', 26, 10);
  g.fillStyle = palette.cream; rrect(g, p.x, p.y, p.w, p.h, 30); g.fill();
  g.shadowColor = 'transparent';
  g.strokeStyle = palette.xmas; g.lineWidth = 3; g.setLineDash([14, 10]); rrect(g, p.x + 12, p.y + 12, p.w - 24, p.h - 24, 20); g.stroke(); g.setLineDash([]);
  // The modules, a row's runs at a time, in whole pixels.
  g.fillStyle = palette.ink;
  qr.forEach((row, r) => {
    for (let c = 0; c < row.length;) {
      if (!row[c]) { c++; continue; }
      let e = c; while (e < row.length && row[e]) e++;
      g.fillRect(p.qx + c * p.m, p.qy + r * p.m, (e - c) * p.m, p.m);
      c = e;
    }
  });
  // The words, right of the code's quiet zone, centred in the space left.
  const tx0 = p.qx + p.side + QR_QUIET * p.m + 8, tw = p.x + p.w - 44 - tx0, cx = tx0 + tw / 2;
  const scan = fitLines(measurer(sc, true), sc.tx.scan, tw, [{ lines: 2, px: 60, minPx: 42 }, { lines: 3, px: 50, minPx: 30 }]);
  const lh = scan.px * 1.22, hostPx = 30, hostGap = sc.tx.host ? 26 : 0;
  const block = lh * scan.lines.length + (sc.tx.host ? hostGap + hostPx : 0);
  let y = p.y + (p.h - block) / 2;
  g.fillStyle = palette.ink; g.font = font(sc, scan.px, true); g.textAlign = 'center'; g.textBaseline = 'middle';
  scan.lines.forEach((l, i) => g.fillText(l, cx, y + lh * (i + 0.5)));
  y += lh * scan.lines.length + hostGap;
  if (sc.tx.host) {
    const host = ellipsize(measurer(sc, false, 600), sc.tx.host, hostPx, tw);
    g.globalAlpha = 0.6; g.font = font(sc, hostPx, false, 600); g.fillText(host, cx, y + hostPx / 2);
    g.globalAlpha = 1;
  }
  g.restore();
  return p.y;
}

/** Headline sizes: `ask` is a short call, big; `show` carries the numbers and stays on one line when it can, so the
 * avatar keeps its room; `opened` sits above two columns. */
export const HEADLINE_ASK: FitTry[] = [{ lines: 1, px: 112, minPx: 80 }, { lines: 2, px: 84, minPx: 58 }];
// The score is on the tier strip. Cap the shorter counts line so it doesn't crowd a tall stack.
export const HEADLINE_SHOW: FitTry[] = [{ lines: 1, px: 60, minPx: 56 }, { lines: 2, px: 60, minPx: 56 }];
const HEADLINE_OPENED: FitTry[] = [{ lines: 1, px: 96, minPx: 76 }, { lines: 2, px: 86, minPx: 54 }];
export const TEXT_W = CARD_W - 2 * 72;
/** Line height of the big lettering, as a multiple of its size. */
export const LINE = 1.18;
/** The name tag's height, the counts pill's, and the column's gaps. */
const TAG_H = 96, COUNTS_H = 58, TAG_GAP = 24, COUNTS_GAP = 16, PANEL_GAP = 22;
/** The largest avatar patch the ask/show column draws (one low hat could otherwise make it fill the card). */
const SIDE_MAX = 560;

/**
 * The ask/show column, top down: the hats reaching `head`·side above the patch, the patch, the name tag sewn on its
 * bottom edge, the headline (`headH` tall), the counts pill when there is one. The patch takes all the height left
 * (up to SIDE_MAX) and the column is centred between `top` and `bottom`.
 */
export function columnLayout(o: { head: number; headH: number; counts: boolean; top: number; bottom: number }): { side: number; ay: number; tagCy: number; headTop: number; countsTop: number } {
  const head = Math.max(o.head, PATCH_SNOW), k = 1 + head + PATCH_EDGE;
  const below = TAG_H / 2 + TAG_GAP + o.headH + (o.counts ? COUNTS_GAP + COUNTS_H : 0), avail = o.bottom - o.top;
  const side = Math.min(SIDE_MAX, (avail - below) / k), off = Math.max(0, (avail - side * k - below) / 2);
  const ay = o.top + off + side * head, tagCy = ay + side + side * PATCH_EDGE, headTop = tagCy + TAG_H / 2 + TAG_GAP;
  return { side, ay, tagCy, headTop, countsTop: headTop + o.headH + COUNTS_GAP };
}
/** Where the card's content ends: above the QR panel of a code of `modules` modules. */
export const contentBottom = (modules: number): number => qrPanel(modules).y - PANEL_GAP;

function drawCard(sc: CardScene): void {
  const { g, template, tx } = sc;
  sc.fabric.draw(g, { time: 0, bulge: null });
  qrBlock(sc);
  const bottom = contentBottom(sc.qr.length), top = CONTENT_TOP;
  const counts = template === 'ask' ? '' : tx.tiers ? `${tx.scoreText} · ${tx.tiers}` : template === 'show' ? tx.scoreText : '';
  const head = Math.max(sc.avatar.headRatio, PATCH_SNOW);

  if (template === 'opened' && sc.hat && sc.skin && sc.hatBox) {
    const headline = fitLines(measurer(sc, true), tx.opened, TEXT_W, HEADLINE_OPENED);
    const headH = headline.lines.length * headline.px * LINE;
    const rowTop = top + headH + 44, rowBottom = bottom - (counts ? COUNTS_H + 20 : 0), rowH = rowBottom - rowTop;
    // Left: the avatar wearing its hats, the name tag sewn on its bottom edge.
    const side = Math.min(400, (rowH - TAG_H * 0.5) / (1 + head + PATCH_EDGE));
    const groupH = side * (1 + head + PATCH_EDGE) + TAG_H * 0.5;
    const ay = rowTop + (rowH - groupH) / 2 + side * head, lx = 290;
    // Right: the opened hat on its tier's burst, the badge under it.
    const rx = 790, boxW = 440, badgeH = 92 + 16 + 44, boxTop = rowTop, boxH = rowH - badgeH - 24;
    const hb = sc.hatBox, cuff = Math.min(380, boxW / (hb.r - hb.l), boxH / (hb.b - hb.t));
    const hx = rx - ((hb.l + hb.r) / 2) * cuff, hy = boxTop + (boxH - (hb.b - hb.t) * cuff) / 2 - hb.t * cuff;
    const bcy = hy + ((hb.t + hb.b) / 2) * cuff;
    burst(sc, rx, bcy, Math.max(hb.r - hb.l, hb.b - hb.t) * cuff * 0.72, sc.hat.rarity);
    lettering(sc, headline, CARD_W / 2, top);
    patch(sc, lx - side / 2, ay, side);
    nameTag(sc, lx, ay + side + side * PATCH_EDGE, 470);
    g.save(); shadow(sc, 'rgba(0,0,0,.35)', 14, 8); drawSkin(g, sc.skin, hx, hy, cuff); g.restore();
    tierBadge(sc, sc.hat.rarity, rx, hy + hb.b * cuff + 24, 460);
    if (counts) countsPill(sc, counts, CARD_W / 2, bottom - COUNTS_H);
    return;
  }

  const headline = fitLines(measurer(sc, true), template === 'show' ? tx.show : tx.ask, TEXT_W, template === 'show' ? HEADLINE_SHOW : HEADLINE_ASK);
  const L = columnLayout({ head, headH: headline.lines.length * headline.px * LINE, counts: !!counts, top, bottom }), cx = CARD_W / 2;
  patch(sc, cx - L.side / 2, L.ay, L.side);
  nameTag(sc, cx, L.tagCy, 760);
  lettering(sc, headline, cx, L.headTop);
  if (counts) countsPill(sc, counts, cx, L.countsTop);
}
