import sharp from 'sharp';
import { shade } from '@/shared/color';
import { OG_HEIGHT, OG_WIDTH } from '@/shared/limits';
import { derive } from '@/shared/palette';
import { crownScale, defaultFit, normalizeFit, photoBox, photoCrop } from '@/shared/portrait';
import { hatGeometry, spriteKey } from '@/shared/hats/render';
import { COLS, EARFLAP, PRESETS } from '@/shared/hats/kit';
import type { Anchor, HatImage, HatSpec, PortraitFit } from '@/shared/types';
import { KIT_HATS } from './og-hats';

// The link preview (1200×630) and the site icons. No text is drawn (the server has no fonts): the words are in the
// page's title and description. Everything is one SVG rendered by sharp; pictures are resized by sharp first and
// embedded at the size they are drawn.

const OG_W = OG_WIDTH;
const OG_H = OG_HEIGHT;
/** The avatar's side in the preview. */
const OG_AVATAR = 420;
/** The product's teal (the home page and the theme colour). */
const TEAL = '#2F9A94';

/** A hat to draw: the picture (any format sharp reads: a stored WebP, a preset PNG or a knitted SVG) and its placement. */
export interface OgHat { webp: Uint8Array; image: Omit<HatImage, 'url'> }

// Pictures come from our own storage, already normalised; the guard rails are those of images.ts.
const SAFE = { animated: false, limitInputPixels: 24_000_000, failOn: 'error' } as const;
const HEX = /^#[0-9a-f]{6}$/i;
const MAT = 11;               // the cream mat around the avatar, as on the page (stage.drawPatch)
const f = (v: number) => Math.round(v * 100) / 100;
/** A 256-colour PNG (dithered): a third of the size, so chat apps that refuse large previews (about 300 KB) still show it. */
const PNG = { palette: true, quality: 90, effort: 7, compressionLevel: 9 } as const;

/* ---------- ready-made hats ---------- */

const KIT_SIZE = 100;
const KIT_BY_KEY = new Map(
  (Object.keys(KIT_HATS) as (keyof typeof KIT_HATS)[]).map((id) => [spriteKey(PRESETS[id], KIT_SIZE), KIT_HATS[id]]),
);

// The six sprites are exact browser renders. Other designs use the same stitch geometry,
// palette and anchor, with small SVG toppers sized for the thumbnail. Only calculated
// numbers and colours normalised by shade() enter the SVG.
export function kitHat(spec: HatSpec): OgHat {
  const hit = KIT_BY_KEY.get(spriteKey(spec, KIT_SIZE));
  if (hit) return { webp: Buffer.from(hit.png, 'base64'), image: hit.image };

  const bw = 300, cw = bw / (COLS + 1.4), ch = cw * 0.86;
  const { w, h, ax, ay, stitches, rows, brimRows, topperAt } = hatGeometry(spec, bw);
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g transform="translate(${ax} ${ay})" stroke-linecap="round" stroke-linejoin="round">`];
  const crown = -rows * ch;
  if (spec.shape === 'earflap') {
    for (const sign of [-1, 1]) {
      parts.push(`<path transform="translate(${f(sign * EARFLAP.offset * cw)} 0) scale(${f(sign * cw)} ${f(cw)})" d="${EARFLAP.path}" fill="${shade(spec.brim, -0.18)}" stroke="${shade(spec.brim, 0.3)}" stroke-width="0.28"/>`);
    }
  }
  const ears = spec.topper === 'cat' || spec.topper === 'dog';
  if (ears || spec.topper === 'antler') {
    for (const sign of [-1, 1]) {
      const path = spec.topper === 'cat' ? 'M48 20 L96 -40 L112 78 Z'
        : spec.topper === 'dog' ? 'M59 20 Q155 18 143 122 Q70 129 59 20' : 'M73 33 L83 -39 M81 -11 L112 -24 M78 7 L53 -11';
      parts.push(`<path transform="translate(0 ${crown}) scale(${sign} 1)" d="${path}" fill="${ears ? shade(spec.ear || spec.body, 0) : 'none'}" stroke="${shade(spec.ear || spec.accent || spec.body, -0.15)}" stroke-width="${ears ? 7 : 14}"/>`);
    }
  }
  for (const { x, y, sw, color, shade: tone } of stitches) {
    parts.push(`<rect x="${f(x - sw * 0.55)}" y="${f(y - ch * 1.05)}" width="${f(sw * 1.1)}" height="${f(ch * 1.18)}" fill="${shade(color, tone - 0.24)}"/>`,
      `<path d="M${f(x - sw * 0.28)} ${f(y - ch)} l${f(sw * 0.28)} ${f(ch * 0.85)} ${f(sw * 0.28)} ${f(-ch * 0.85)}" fill="none" stroke="${shade(color, tone)}" stroke-width="${f(sw * 0.41)}"/>`);
  }
  for (let i = 0; i < COLS; i++) {
    const x = (i - (COLS - 1) / 2) * cw, y = -0.6 * ch * (x / (cw * COLS / 2)) ** 2;
    parts.push(`<path d="M${f(x)} ${f(y)} v${f(-brimRows * ch)}" stroke="${shade(spec.brim, i % 2 ? -0.08 : 0.04)}" stroke-width="${f(cw * 1.13)}"/>`);
  }
  const x = f(topperAt.x), y = f(topperAt.y);
  if (spec.shape === 'beret') {
    parts.push(`<path transform="translate(${x} ${y})" d="M0 5 Q-2 -15 -12 -21" stroke="${shade(spec.brim, -0.15)}" stroke-width="16" fill="none"/>`);
  } else if (spec.topper === 'pom') {
    parts.push(`<circle cx="${x}" cy="${y}" r="41" fill="${shade(spec.pom || spec.accent || '#ffffff', 0)}"/>`);
  } else if (spec.topper === 'star') {
    parts.push(`<path transform="translate(${x} ${y})" d="M0 -49 L14 -16 48 -15 21 7 30 41 0 22 -30 41 -21 7 -48 -15 -14 -16Z" fill="${shade(spec.star || spec.accent || '#ffe28a', 0)}"/>`);
  }
  parts.push('</g></svg>');
  return { webp: Buffer.from(parts.join('')), image: { w, h, ax, ay, bw } };
}

/* ---------- background ---------- */

/** Knitted fabric: columns of V stitches (two leaning loops each) over a darker gap colour, `s` px per stitch. */
function knitPattern(id: string, s: number, stitch: string, gap: string, light: string): string {
  const w = s, h = s * 0.8, rx = s * 0.25, ry = s * 0.47, cy = h / 2;
  const loop = (cx: number, deg: number) =>
    `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" transform="rotate(${deg} ${f(cx)} ${f(cy)})" fill="${stitch}"/>` +
    `<ellipse cx="${f(cx - deg * 0.012 * s)}" cy="${f(cy - ry * 0.25)}" rx="${f(rx * 0.35)}" ry="${f(ry * 0.5)}" transform="rotate(${deg} ${f(cx)} ${f(cy)})" fill="${light}" opacity=".22"/>`;
  return `<pattern id="${id}" width="${f(w)}" height="${f(h)}" patternUnits="userSpaceOnUse">` +
    `<rect width="${f(w)}" height="${f(h)}" fill="${gap}"/>${loop(w * 0.27, -28)}${loop(w * 0.73, 28)}</pattern>`;
}

/** The page palette's tones for a background colour (`derive` keeps a palette colour as it is); gap: between stitches. */
interface Tones { bg: string; gap: string; deep: string; lift: string; cream: string; stitch: string }

function tones(bg: string): Tones {
  const base = HEX.test(bg) ? bg : TEAL;
  const p = derive(base, base);
  return { bg: base, gap: shade(base, -0.14), deep: p.bgDeep, lift: p.bgLift, cream: p.cream, stitch: p.xmas };
}

/** The preview's background: knitted fabric in the page colour, a lighter knitted border and a cream running stitch. */
function backgroundSvg(t: Tones): string {
  const band = 30, run = 46;
  return `<defs>${knitPattern('knit', 22, t.bg, t.gap, t.lift)}${knitPattern('rib', 22, t.lift, shade(t.lift, -0.12), t.cream)}</defs>` +
    `<rect width="${OG_W}" height="${OG_H}" fill="url(#rib)"/>` +
    `<rect x="${band}" y="${band}" width="${OG_W - 2 * band}" height="${OG_H - 2 * band}" rx="14" fill="url(#knit)"/>` +
    `<rect x="${band}" y="${band}" width="${OG_W - 2 * band}" height="${OG_H - 2 * band}" rx="14" fill="none" stroke="${t.deep}" stroke-opacity=".55" stroke-width="3"/>` +
    `<rect x="${run}" y="${run}" width="${OG_W - 2 * run}" height="${OG_H - 2 * run}" rx="10" fill="none" stroke="${t.cream}" stroke-opacity=".8" stroke-width="4" stroke-linecap="round" stroke-dasharray="13 11"/>`;
}

/** A fair-isle snowflake knitted in `col`: 9×9 V stitches of `st` px, centred on (cx, cy). */
function snowflake(cx: number, cy: number, st: number, col: string, opacity: number): string {
  const rows = ['....#....', '.#..#..#.', '..#.#.#..', '...###...', '#########', '...###...', '..#.#.#..', '.#..#..#.', '....#....'];
  const rx = st * 0.25, ry = st * 0.47;
  const v = (x: number, y: number) => ([[-0.23, -28], [0.23, 28]] as const).map(([dx, deg]) =>
    `<ellipse cx="${f(x + dx * st)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}" transform="rotate(${deg} ${f(x + dx * st)} ${f(y)})"/>`).join('');
  const cells = rows.flatMap((row, r) => [...row].flatMap((c, k) => (c === '#' ? [v(cx + (k - 4) * st, cy + (r - 4) * st * 0.86)] : [])));
  return `<g fill="${col}" opacity="${opacity}">${cells.join('')}</g>`;
}

const SNOW_ST = 13;
/** The snowflakes' centres: left and right of the centre square. */
const SNOW_X = [230, OG_W - 230];

/* ---------- pictures ---------- */

const dataUri = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;

/** The same centre-square crop as drawPortrait, applied before resizing to keep zoom inexpensive. */
async function croppedAvatar(bytes: Uint8Array, pose: PortraitFit, pixels: number): Promise<string> {
  const avatar = sharp(bytes, SAFE);
  const { width, height } = await avatar.metadata();
  const side = Math.min(width, height), crop = photoCrop(pose);
  const size = Math.max(1, Math.round(crop.side * side));
  const offset = (dimension: number, start: number) =>
    Math.min(dimension - size, Math.max(0, Math.round((dimension - side) / 2 + start * side)));
  return dataUri(await avatar.extract({
    left: offset(width, crop.x), top: offset(height, crop.y), width: size, height: size,
  }).resize(Math.round(pixels)).png().toBuffer());
}

/** The square never shrinks to fit a hat. Its outer clip also trims any overhanging crown. */
export function ogLayout(anchor: Anchor, images: OgHat['image'][], fit?: PortraitFit | null) {
  const size = OG_AVATAR, x0 = (OG_W - size) / 2, y0 = (OG_H - size) / 2;
  const pose = fit ? normalizeFit(fit) : defaultFit(anchor);
  const image = images.at(-1);
  const slot = { x: x0 + size * pose.x, y: y0 + size * pose.y, w: size * pose.w, a: pose.tilt };
  return { x0, y0, size, pose, hats: image ? [{ slot, q: slot.w / image.bw }] : [] };
}

async function hatSvg(hat: OgHat, layout: ReturnType<typeof ogLayout>) {
  const { slot, q } = layout.hats[0], vertical = q * crownScale(layout.pose, hat.image);
  const w = hat.image.w * q, h = hat.image.h * vertical;
  const href = dataUri(await sharp(hat.webp, SAFE)
    .resize(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), { fit: 'fill' }).png().toBuffer());
  return `<g transform="translate(${f(slot.x)} ${f(slot.y)}) rotate(${f(slot.a * 180 / Math.PI)})">` +
    `<image x="${f(-hat.image.ax * q)}" y="${f(-hat.image.ay * vertical)}" width="${f(w)}" height="${f(h)}" href="${href}"/></g>`;
}

/** A square photo or a stitched medallion. Both clip only the photo, leaving the hat on top. */
function portraitSvg(layout: ReturnType<typeof ogLayout>, avatar: string): string {
  const { x0, y0, size, pose } = layout;
  const box = photoBox(pose.mode), diameter = box.side * size, x = x0 + size * box.x, y = y0 + size * box.y;
  const image = `<image x="${f(x)}" y="${f(y)}" width="${f(diameter)}" height="${f(diameter)}" href="${avatar}"/>`;
  if (pose.mode === 'photo') return image;
  const centre = `cx="${f(x + diameter / 2)}" cy="${f(y + diameter / 2)}"`;
  const flakes = [[0.15, 0.14, 3.8], [0.85, 0.32, 4.7], [0.14, 0.75, 3.4], [0.82, 0.91, 2.6]]
    .map(([px, py, st]) => snowflake(x0 + size * px, y0 + size * py, st, '#fff2cd', 0.93)).join('');
  return `<defs>${knitPattern('patch', 8, '#1d766c', '#134c49', '#4b9386')}` +
    `<clipPath id="medal"><circle ${centre} r="${f(diameter / 2)}"/></clipPath></defs>` +
    `<rect x="${x0}" y="${y0}" width="${size}" height="${size}" fill="url(#patch)"/>${flakes}` +
    `<circle ${centre} r="${f(diameter / 2 + 0.013 * size)}" fill="#fff5db"/>` +
    `<g clip-path="url(#medal)">${image}</g>` +
    `<circle ${centre} r="${f(diameter / 2 - 0.011 * size)}" fill="none" stroke="#fff4d8" stroke-dasharray="4 2.5"/>`;
}

/** The selected gift at the saved pose, including for a legacy page's most recently worn hat. */
export async function composeOgImage(o: {
  avatar: Uint8Array; hats: OgHat[]; anchor: Anchor; bg: string; fit?: PortraitFit | null;
}): Promise<Uint8Array> {
  const t = tones(o.bg), hat = o.hats.at(-1);
  const layout = ogLayout(o.anchor, hat ? [hat.image] : [], o.fit);
  const { x0, y0, size, pose } = layout, radius = size * 0.2;
  const [avatar, hatLayer] = await Promise.all([
    croppedAvatar(o.avatar, pose, size * photoBox(pose.mode).side),
    hat ? hatSvg(hat, layout) : '',
  ]);
  const flakes = SNOW_X.map(x => snowflake(x, OG_H / 2, SNOW_ST, t.cream, 0.5)).join('');
  // A soft mat in vector layers avoids a full-size SVG blur on every new portrait.
  const mat = (padding: number, dy: number, fill: string, opacity: number) =>
    `<rect x="${x0 - padding}" y="${y0 + dy - padding}" width="${size + 2 * padding}" height="${size + 2 * padding}" rx="${radius + padding}" fill="${fill}" opacity="${opacity}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_W}" height="${OG_H}">${backgroundSvg(t)}${flakes}` +
    `<defs><clipPath id="av"><rect x="${x0}" y="${y0}" width="${size}" height="${size}" rx="${radius}"/></clipPath></defs>` +
    mat(MAT + 10, 10, '#120807', 0.06) + mat(MAT + 5, 8, '#120807', 0.09) +
    mat(MAT, 6, '#120807', 0.16) + mat(MAT, 0, t.cream, 1) +
    `<g clip-path="url(#av)">${portraitSvg(layout, avatar)}${hatLayer}</g>` +
    `<rect x="${x0 - 5.5}" y="${y0 - 5.5}" width="${size + 11}" height="${size + 11}" rx="${radius + 4}" fill="none" stroke="${t.stitch}" stroke-width="2.5" stroke-dasharray="7 6"/></svg>`;
  // Reserve the full indexed palette for photo cards. Reduced dithering keeps
  // the knitted border consistent and a typical chat preview under 300 KB.
  return new Uint8Array(await sharp(Buffer.from(svg)).png({ ...PNG, quality: 96, dither: 0.4, effort: 1 }).toBuffer());
}

/* ---------- the default preview and the icons ---------- */

/** The classic hat (the browser's own drawing) with its picture's box centred on (cx, cy), `w` px across its cuff. */
function classicHat(cx: number, cy: number, w: number, deg: number): string {
  const { png, image } = KIT_HATS.classic, q = w / image.bw;
  const x = cx + (image.ax - image.w / 2) * q, y = cy + (image.ay - image.h / 2) * q;
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(${deg})"><image x="${f(-image.ax * q)}" y="${f(-image.ay * q)}" ` +
    `width="${f(image.w * q)}" height="${f(image.h * q)}" href="data:image/png;base64,${png}"/></g>`;
}

const SHADOW = '<filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity=".3"/></filter>';

let defaultPng: Promise<Uint8Array> | null = null;

/** The preview of the home page and of a page that cannot be shown: the classic hat on teal fabric. Made once. */
export function defaultOgImage(): Promise<Uint8Array> {
  defaultPng ??= (async () => {
    const t = tones(TEAL);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_W}" height="${OG_H}">${backgroundSvg(t)}<defs>${SHADOW}</defs>` +
      SNOW_X.map((x) => snowflake(x, OG_H / 2, SNOW_ST, t.cream, 0.6)).join('') +
      `<g filter="url(#sh)">${classicHat(OG_W / 2, OG_H / 2 + 4, 380, -5)}</g></svg>`;
    return new Uint8Array(await sharp(Buffer.from(svg)).png(PNG).toBuffer());
  })();
  defaultPng.catch(() => { defaultPng = null; });
  return defaultPng;
}

/**
 * A square icon: the classic hat on teal, knitted from 120 px up (plain below, where stitches would only blur).
 * Small sizes are RGBA PNGs (what favicon.ico entries need); large ones 256-colour, to stay small.
 */
export async function iconImage(size: number): Promise<Uint8Array> {
  const t = tones(TEAL), S = 512;
  const fabric = size >= 120
    ? `<defs>${knitPattern('knit', 30, t.bg, t.gap, t.lift)}</defs><rect width="${S}" height="${S}" fill="url(#knit)"/>`
    : `<rect width="${S}" height="${S}" fill="${t.bg}"/>`;
  // Small icons are drawn bigger (no corner rounding to survive); large ones leave room for the platform's rounding.
  const w = size >= 120 ? S * 0.66 : S * 0.76;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">${fabric}${classicHat(S / 2, S / 2, w, -4)}</svg>`;
  const out = sharp(Buffer.from(svg)).resize(size, size);
  return new Uint8Array(await (size >= 120 ? out.png(PNG) : out.ensureAlpha().png({ compressionLevel: 9 })).toBuffer());
}
