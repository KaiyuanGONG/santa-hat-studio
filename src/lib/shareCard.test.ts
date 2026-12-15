// The share card's pure parts: what the QR code carries, where it sits, which templates are offered, text that fits.
import { vi } from 'vitest';
import { CARD_CROP, CARD_H, CARD_W, cardHost, cardQr, columnLayout, CONTENT_TOP, contentBottom, HEADLINE_ASK, HEADLINE_SHOW, LINE, QR_BORDER, QR_MIN, QR_QUIET, qrPanel, shareChoice, TEXT_W } from './shareCard';
import { breakTokens, ellipsize, fitLines, type Measure } from './textFit';
import { qrMatrix } from './qr';
import type { Rarity } from '@/shared/rarity';
import type { PublicGift, PublicHat } from '@/shared/types';
import { t } from '@/shared/messages';
import { hatCounts } from './labels';
import { PAGE_MAX_GIFTS } from '@/shared/limits';
import { PRESETS } from '@/shared/hats/kit';

vi.mock('./qr', async importOriginal => {
  const real = await importOriginal<typeof import('./qr')>();
  return { qrMatrix: vi.fn(real.qrMatrix) };
});

test('the QR code carries the plain page URL: never the manage link\'s key, never a query string', () => {
  const spy = vi.mocked(qrMatrix);
  spy.mockClear();
  cardQr('https://santa.example/p/abcdefghjk#k=SECRET-owner-token-123');
  cardQr('https://santa.example/p/abcdefghjk?from=singlemessage&isappinstalled=0');
  cardQr('https://santa.example/p/abcdefghjk?x=1#k=SECRET');
  expect(spy).toHaveBeenCalledTimes(3);
  for (const [text] of spy.mock.calls) {
    expect(text).toBe('https://santa.example/p/abcdefghjk');
    expect(text).not.toContain('#');
    expect(text).not.toContain('?');
  }
  expect(cardHost('https://santa.example/p/abc#k=x')).toBe('santa.example');
  expect(cardHost('not a url')).toBe('');
});

test('the QR code is at least QR_MIN px in whole-pixel modules, with a 4-module quiet zone, in a panel below the crop\'s content', () => {
  expect(QR_MIN).toBeGreaterThanOrEqual(260);
  expect(QR_BORDER).toBe(12 + 3 / 2);                  // drawn 12 px in, 3 px wide
  for (const n of [21, 25, 29, 33, 37, 41]) {
    const p = qrPanel(n);
    expect(Number.isInteger(p.m)).toBe(true);
    expect(p.side).toBe(p.m * n);
    expect(p.side).toBeGreaterThanOrEqual(QR_MIN);
    // the cream around the code, inside the stitched border, is at least QR_QUIET modules
    expect(p.qx - (p.x + QR_BORDER)).toBeGreaterThanOrEqual(QR_QUIET * p.m);
    expect(p.qy - (p.y + QR_BORDER)).toBeGreaterThanOrEqual(QR_QUIET * p.m);
    expect(p.y + p.h - QR_BORDER - (p.qy + p.side)).toBeGreaterThanOrEqual(QR_QUIET * p.m);
    expect(p.y + p.h).toBeLessThanOrEqual(CARD_H);
    expect(p.x + p.w).toBeLessThanOrEqual(CARD_W);
    // the panel starts in the crop's lower part: the content above it keeps at least 2/3 of the crop
    expect(p.y - CARD_CROP.top).toBeGreaterThan(CARD_W * 0.7);
  }
  // a typical URL: the real matrix fits
  const n = qrMatrix('https://santa-hat.vercel.app/p/abcdefghjk').length;
  expect(qrPanel(n).side).toBeLessThanOrEqual(300);
});

const hat = (rarity: Rarity): PublicHat => ({ id: 'h-' + rarity, spec: PRESETS.classic, image: null, status: 'ready', source: 'avatar', rarity });
const gift = (id: string, rarity: Rarity, createdAt: string, self = false): PublicGift => ({ id, hat: hat(rarity), giverName: 'x', message: '', createdAt, self });

describe('which templates are offered', () => {
  test('the owner with no friend gift yet: ask (chosen) and show', () => {
    const c = shareChoice({ giftCount: 1, gifts: [gift('self', 'N', '2026-12-01', true)] }, { who: 'owner' });
    expect(c).toEqual({ templates: ['ask', 'show'], initial: 'ask', hat: null });
  });
  test('the owner with friend gifts: all three, show chosen; opened shows the rarest, newest first', () => {
    const gifts = [gift('self', 'N', '2026-12-01', true), gift('a', 'SR', '2026-12-02'), gift('b', 'N', '2026-12-05'), gift('c', 'SR', '2026-12-03')];
    const c = shareChoice({ gifts, giftCount: gifts.length }, { who: 'owner' });
    expect(c.templates).toEqual(['ask', 'show', 'opened']);
    expect(c.initial).toBe('show');
    expect(c.hat).toBe(gifts[3]!.hat);
  });
  test('a full gallery can still be shared without asking for more hats', () => {
    const gifts = [gift('a', 'SR', '2026-12-01')];
    const c = shareChoice({ gifts, giftCount: PAGE_MAX_GIFTS }, { who: 'owner' });
    expect(c.templates).toEqual(['show', 'opened']);
    expect(c.initial).toBe('show');
  });
  test('a friend: never ask; opened chosen from SR up, else show', () => {
    for (const r of ['N', 'R'] as const) expect(shareChoice({ gifts: [], giftCount: 0 }, { who: 'friend', hat: hat(r) })).toMatchObject({ templates: ['show', 'opened'], initial: 'show' });
    for (const r of ['SR', 'SSR', 'UR'] as const) {
      const h = hat(r);
      expect(shareChoice({ gifts: [], giftCount: 0 }, { who: 'friend', hat: h })).toEqual({ templates: ['show', 'opened'], initial: 'opened', hat: h });
    }
  });
});

/** A stand-in for canvas measureText: CJK characters 1 em, everything else 0.56 em. */
const measure: Measure = (text, px) => [...text].reduce((w, ch) => w + (/[　-鿿＀-￯]/u.test(ch) ? px : px * 0.56), 0);

describe('text on the card never overflows', () => {
  test('the invitation asks for one word and gives the scan action separately, with the name on the tag', () => {
    for (const [locale, ask, scan] of [
      ['zh-CN', '用一个词形容我', '扫码给我织顶帽子'],
      ['en', 'Describe me in one word', 'Scan to knit me a hat'],
    ] as const) {
      expect(t(locale, 'card.ask')).toBe(ask);
      expect(t(locale, 'card.scan')).toBe(scan);
      const { lines, px } = fitLines(measure, ask, TEXT_W, HEADLINE_ASK);
      expect(lines.join('').replace(/\s/g, '')).toBe(ask.replace(/\s/g, ''));
      for (const line of lines) expect(measure(line, px)).toBeLessThanOrEqual(TEXT_W);
    }
  });

  test('break pieces: Latin words stay whole, CJK breaks per character, punctuation stays with its neighbour', () => {
    expect(breakTokens("Sam's Christmas sweater")).toEqual(["Sam's", ' ', 'Christmas', ' ', 'sweater']);
    expect(breakTokens('我的毛衣：40 分，「暴富」帽')).toEqual(['我', '的', '毛', '衣：', '40', ' ', '分，', '「暴', '富」', '帽']);
  });

  test('a 12-character Chinese name in the opened headline wraps to at most two lines that fit', () => {
    const text = '我给 一二三四五六七八九十十一 开出了一顶 SSR';
    const f = fitLines(measure, text, 936, [{ lines: 1, px: 96, minPx: 76 }, { lines: 2, px: 86, minPx: 54 }]);
    expect(f.lines.length).toBeLessThanOrEqual(2);
    for (const l of f.lines) expect(measure(l, f.px)).toBeLessThanOrEqual(936);
    expect(f.lines.join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));   // nothing lost when it fits
  });

  test('a 20-character English name on the one-line name tag shrinks, and is cut with … only when it must', () => {
    const name = 'Bartholomew Jonathan';   // 20 characters
    expect(name).toHaveLength(20);
    const f = fitLines(measure, name, 672, [{ lines: 1, px: 64, minPx: 36 }]);
    expect(f.lines).toEqual([name]);
    expect(f.px).toBeLessThan(64);
    expect(measure(f.lines[0]!, f.px)).toBeLessThanOrEqual(672);
    const narrow = fitLines(measure, name, 300, [{ lines: 1, px: 64, minPx: 36 }]);
    expect(narrow.px).toBe(36);
    expect(narrow.lines[0]!.endsWith('…')).toBe(true);
    expect(measure(narrow.lines[0]!, 36)).toBeLessThanOrEqual(300);
  });

  test('a 12-character Chinese name on the name tag fits on one line', () => {
    const f = fitLines(measure, '一二三四五六七八九十十一', 672, [{ lines: 1, px: 64, minPx: 36 }]);
    expect(f.lines).toEqual(['一二三四五六七八九十十一']);
    expect(measure(f.lines[0]!, f.px)).toBeLessThanOrEqual(672);
  });

  test('when even the smallest size of the last try overflows, the last line is cut, every line fits', () => {
    const long = 'Supercalifragilisticexpialidocious '.repeat(6);
    const f = fitLines(measure, long, 400, [{ lines: 2, px: 60, minPx: 40 }]);
    expect(f.lines).toHaveLength(2);
    for (const l of f.lines) expect(measure(l, 40)).toBeLessThanOrEqual(400);
    expect(f.lines[1]!.endsWith('…')).toBe(true);
    expect(ellipsize(measure, 'short', 40, 400)).toBe('short');
  });

  test('the show headline breaks after the colon', () => {
    const f = fitLines(measure, '我的圣诞毛衣：250 分，12 顶帽子', 936, [{ lines: 1, px: 112, minPx: 80 }, { lines: 2, px: 94, minPx: 58 }]);
    expect(f.lines).toEqual(['我的圣诞毛衣：', '250 分，12 顶帽子']);
  });
});

describe('the show card keeps the avatar big', () => {
  const headline = (locale: 'zh-CN' | 'en') => hatCounts(12, 13, (k, v) => t(locale, k, v));
  const zh = headline('zh-CN');
  test('the poster separates the starter hat from gifts', () => {
    expect(zh).toBe('朋友送 12 顶 · 自选 1 顶');
    expect(headline('en')).toBe('12 gifts · 1 starter hat');
  });
  test('the owner\'s show headline stays on one line (at least 56 px) in both languages', () => {
    for (const text of [zh, headline('en')]) {
      const f = fitLines(measure, text, TEXT_W, HEADLINE_SHOW);
      expect(f.lines).toHaveLength(1);
      expect(f.px).toBeGreaterThanOrEqual(56);
    }
  });
  test('the patch is at least 360 px wide with one, two or three hats (head-room up to its 0.6 cap), and the column fits', () => {
    const f = fitLines(measure, zh, TEXT_W, HEADLINE_SHOW), headH = f.lines.length * f.px * LINE;
    for (const modules of [25, 29, 33]) {
      const bottom = contentBottom(modules);
      let prev = Infinity;
      for (const head of [0.15, 0.3, 0.45, 0.6]) {                // one low hat … three hats at the cap
        const L = columnLayout({ head, headH, counts: true, top: CONTENT_TOP, bottom });
        expect(L.side).toBeGreaterThanOrEqual(360);
        expect(L.side).toBeLessThanOrEqual(prev);
        prev = L.side;
        expect(L.ay - L.side * head).toBeGreaterThanOrEqual(CONTENT_TOP - 1e-6);   // the hats stay inside the crop's top
        expect(L.countsTop + 58).toBeLessThanOrEqual(bottom + 1e-6);              // the pill ends above the panel
        expect(L.side).toBeLessThanOrEqual(CARD_W - 2 * 72);
      }
    }
  });
});
