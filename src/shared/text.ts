import { MARKS_PER_GRAPHEME } from './limits';

// C0/C1 controls, zero-width space, word joiner, BOM, bidi embeddings/overrides and isolates.
// U+200C / U+200D are kept: emoji sequences and some scripts need them.
const STRIP = /[\u{0000}-\u{001F}\u{007F}-\u{009F}\u{200B}\u{2060}\u{FEFF}\u{202A}-\u{202E}\u{2066}-\u{2069}]/gu;
// Whitespace runs become one space; U+FEFF counts as whitespace in JS regexes, but it is stripped instead.
const SPACES = /[^\S\u{FEFF}]+/gu;
const MARK = /\p{M}/gu;
// A surrogate pair, or a lone surrogate (no `u` flag: this matches UTF-16 code units).
const SURROGATE = /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g;

/**
 * Drops lone surrogates anywhere (pairs are kept), so the string is well-formed UTF-16 (storable, printable).
 * `String.prototype.isWellFormed` skips the scan when the browser has it. Not `toWellFormed`: that turns them into
 * U+FFFD instead of dropping them, which would make old and new browsers clean the same text differently.
 */
function dropLoneSurrogates(s: string): string {
  const isWellFormed = (s as { isWellFormed?: () => boolean }).isWellFormed;
  if (typeof isWellFormed === 'function' && isWellFormed.call(s)) return s;
  return s.replace(SURROGATE, (m) => (m.length === 2 ? m : ''));
}

type Segmenter = { segment(s: string): Iterable<{ segment: string }> };
let segmenter: Segmenter | undefined;

/** Grapheme clusters via Intl.Segmenter when the browser has it, else code points. */
function* eachGrapheme(s: string): Generator<string> {
  const Seg = (Intl as { Segmenter?: new () => Segmenter }).Segmenter;
  if (typeof Seg !== 'function') {
    yield* s;
    return;
  }
  segmenter ??= new Seg();
  for (const g of segmenter.segment(s)) yield g.segment;
}

/** The user-perceived characters of `s` (at most `max` of them: segmenting stops there). */
export function graphemes(s: string, max = Infinity): string[] {
  const out: string[] = [];
  if (max <= 0) return out;
  for (const g of eachGrapheme(s)) {
    out.push(g);
    if (out.length >= max) break;
  }
  return out;
}

/** At most MARKS_PER_GRAPHEME combining marks in one grapheme; the rest are dropped. */
function capMarks(g: string): string {
  let n = 0;
  return g.replace(MARK, (m) => (++n > MARKS_PER_GRAPHEME ? '' : m));
}

/**
 * Text people read (names, notes): NFC, so full-width CJK punctuation (，！？：；（）) is kept as typed.
 * Bounded work for any input: the raw string is cut first, and segmenting stops at `max` graphemes.
 */
export function cleanText(s: string, max: number): string {
  const raw = dropLoneSurrogates(s.slice(0, max * 32 + 64));   // a cut through a pair leaves a lone half: dropped too
  const t = raw.normalize('NFC').replace(SPACES, ' ').replace(STRIP, '').replace(/ {2,}/g, ' ').trim();
  return graphemes(t, max).map(capMarks).join('').trim();
}

/** A word for matching (blocklist, de-duplication): NFKC folds full-width forms, then cleaned and lower-cased. */
export function normalizeWord(s: string): string {
  return cleanText(s.normalize('NFKC'), Number.MAX_SAFE_INTEGER).toLowerCase();
}

/** Typed text cut to at most `max` graphemes, otherwise unchanged (for inputs; cleanText runs on submit). */
export function limitGraphemes(s: string, max: number): string {
  const g = graphemes(s, max + 1);
  return g.length <= max ? s : g.slice(0, max).join('');
}
