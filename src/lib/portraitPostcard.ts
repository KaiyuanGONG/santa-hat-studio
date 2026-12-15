import { isStarter, sampleTier } from '@/shared/display';
import type { PublicGift } from '@/shared/types';
import type { Locale } from '@/shared/messages';
import { rrect } from '@/sweater/gift';
import { canvas, loadImage, release } from './exportImage';
import { hatCardCopy } from './hatCardCopy';
import { cardNumber, hatTitle, type Translate } from './labels';
import { displayFontRegistered } from './displayFont';
import { BODY_STACK, DISPLAY_FACE, DISPLAY_STACK } from './fonts';
import { fitLines } from './textFit';
import { qrMatrix } from './qr';

/** The separate keepsake may include the design word. Never include a
 * management link, visitor referral, name, or any location query/fragment. */
export function postcardDetails(gift: PublicGift, locale: Locale, t: Translate, origin: string, slug?: string) {
  const zh = locale === 'zh-CN', trial = sampleTier(gift);
  const title = hatTitle(gift.hat, t);
  const { badge, line } = hatCardCopy(gift.hat, null, locale, t);
  const tier = gift.hat.status !== 'ready' ? (zh ? '基础针织' : 'CLASSIC') : trial ? t('rail.sample', { tier: trial }) :
    isStarter(gift) ? (zh ? '冬日款' : 'WINTER') : gift.hat.rarity;
  const url = new URL(slug ? '/p/' + encodeURIComponent(slug) : '/', new URL(origin).origin);
  return { title, line, badge, tier, url: url.href, host: url.host,
    heading: zh ? '给头像过个冬' : 'Winter, knitted.',
    invite: slug ? (zh ? '哪个词最像我？' : 'Me in one word?') : (zh ? '今天戴这顶过冬' : 'Winter mode: on.'),
    action: slug ? (zh ? '扫码给我织顶帽子' : 'Scan to knit me a hat') : (zh ? '扫码给头像换顶毛线帽' : 'Scan to try on a winter knit') };
}

export async function makePortraitPostcard(image: string, gift: PublicGift, locale: Locale, t: Translate, slug?: string) {
  const v = postcardDetails(gift, locale, t, location.origin, slug);
  const portrait = await loadImage(image);
  const sample = [v.heading, v.title, v.badge, v.invite, v.tier].join('');
  await Promise.race([
    displayFontRegistered().then(() => document.fonts?.load('72px ' + DISPLAY_FACE, sample)).catch(() => undefined),
    new Promise(resolve => setTimeout(resolve, 900)),
  ]);
  const { c, g } = canvas(1080, 1440, false);
  try {
    const ink = '#193b35', cream = '#fff6df', red = '#a82540';
    const rare = gift.hat.status === 'ready' && ['SSR', 'UR'].includes(gift.hat.rarity) && !isStarter(gift);
    const ground = rare ? '#76223b' : '#12675e';
    function panel(x: number, y: number, w: number, h: number, r: number, colour: string) {
      rrect(g, x, y, w, h, r); g.fillStyle = colour; g.fill();
    }
    function seam(x: number, y: number, w: number, h: number, r: number, colour: string) {
      g.save(); rrect(g, x, y, w, h, r); g.lineWidth = 3.5; g.lineCap = 'round';
      g.strokeStyle = colour; g.setLineDash([12, 12]); g.stroke(); g.restore();
    }
    function label(str: string, x: number, y: number, w: number, px: number, color: string, display = false, lines = 1) {
      const face = display ? '400 ' : '600 ', font = display ? DISPLAY_STACK : BODY_STACK;
      const metrics = fitLines((s, size) => {
        g.font = face + size + 'px ' + font; return g.measureText(s).width;
      }, str, w, [{ lines, px, minPx: Math.floor(.63 * px) }]);
      g.fillStyle = color; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.font = face + metrics.px + 'px ' + font;
      metrics.lines.forEach((s, i) => g.fillText(s, x, y + i * metrics.px * 1.22));
    }
    panel(0, 0, 1080, 1440, 0, ground);
    // A repeating pair of wool loops, drawn in one tile.
    const tile = canvas(24, 21, false);
    tile.g.lineWidth = 7; tile.g.lineCap = 'round';
    for (const sign of [-1, 1]) {
      tile.g.strokeStyle = sign === 1 ? '#ffffff16' : '#1206001a';
      tile.g.beginPath(); tile.g.moveTo(12 + sign * 8, 3); tile.g.lineTo(12 + sign * 2, 17); tile.g.stroke();
    }
    g.fillStyle = g.createPattern(tile.c, 'repeat') ?? ground;
    g.fillRect(0, 0, c.width, c.height); release(tile.c);
    label(v.heading, 72, 81, 682, 72, cream, true);
    label('NO. ' + cardNumber(gift.hat.id), 828, 86, 190, 31, '#ffe49a');
    panel(62, 155, 956, 1230, 62, '#26150842');
    panel(62, 140, 956, 1230, 62, cream);
    seam(79, 156, 922, 1196, 51, '#d7aa76');
    g.save(); rrect(g, 118, 196, 844, 844, 35); g.clip();
    g.imageSmoothingQuality = 'high'; g.drawImage(portrait, 118, 196, 844, 844); g.restore();
    // A cloth label attached across the top seam. The downloaded avatar stays pristine.
    g.save(); g.translate(827, 166); g.rotate(.056);
    panel(-114, -33, 248, 103, 16, '#6d341633');
    panel(-114, -39, 248, 103, 16, rare ? '#ffcd53' : '#ffe59a');
    seam(-104, -29, 228, 83, 11, '#a46022');
    label('✦ ' + v.tier, -84, 13, 193, 47, '#653317', true); g.restore();
    const matrix = qrMatrix(v.url), unit = Math.floor(258 / (matrix.length + 8));
    const square = unit * (matrix.length + 8), left = 827 - Math.floor(square / 2), top = 1198 - Math.floor(square / 2);
    panel(left, top, square, square, 15, '#fff');
    g.fillStyle = '#17312d';
    matrix.forEach((row, y) => row.forEach((v, x) => {
      if (v) g.fillRect(left + (x + 4) * unit, top + (y + 4) * unit, unit, unit);
    }));
    label(v.title + '  ·  ' + v.badge, 120, 1100, 561, 45, red, true);
    label(v.line, 120, 1167, 552, 33, ink, false, 2);
    label(v.invite, 120, 1286, 556, 48, ink, true);
    label(v.action, 68, 1406, 610, 28, cream);
    label(v.host, 706, 1406, 313, 26, cream);
    return c.toDataURL('image/png');
  } finally { release(c); }
}
