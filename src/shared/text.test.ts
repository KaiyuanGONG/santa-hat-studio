import { MARKS_PER_GRAPHEME } from './limits';
import { cleanText, graphemes, limitGraphemes, normalizeWord } from './text';

test('cleanText', () => {
  expect(cleanText('  小\u{200B}满\u{202E} <b>x</b>  ', 12)).toBe('小满 <b>x</b>');
  expect(graphemes(cleanText('👨‍👩‍👧‍👦'.repeat(20), 12)).length).toBe(12);
  expect(cleanText('👨‍👩‍👧‍👦', 12)).toBe('👨‍👩‍👧‍👦');
  expect(normalizeWord(' Ｒich ')).toBe('rich');
});

test('limitGraphemes cuts typed text to a number of graphemes and leaves it otherwise as typed', () => {
  expect(limitGraphemes('  暴富暴富暴富暴富暴富', 8)).toBe('  暴富暴富暴富');
  expect(limitGraphemes('👨‍👩‍👧‍👦👨‍👩‍👧‍👦', 1)).toBe('👨‍👩‍👧‍👦');
  expect(limitGraphemes('abc', 8)).toBe('abc');
});

test('cleanText keeps full-width (CJK) punctuation; normalizeWord still folds width', () => {
  expect(cleanText('圣诞快乐，头别冻着！', 20)).toBe('圣诞快乐，头别冻着！');
  expect(cleanText('（好）：真的？；', 20)).toBe('（好）：真的？；');
  expect(normalizeWord(' Ｒich！ ')).toBe('rich!');
});

test('cleanText strips invisible and control characters but keeps ZWNJ and ZWJ', () => {
  const invisible = ['\u{2060}', '\u{FEFF}', '\u{0085}', '\u{009B}', '\u{2066}', '\u{2067}', '\u{2068}', '\u{2069}', '\u{202A}', '\u{202E}', '\u{200B}', '\u{0007}'];
  for (const c of invisible) expect(cleanText(`a${c}b`, 12), `U+${c.codePointAt(0)!.toString(16)}`).toBe('ab');
  expect(cleanText('a\u{200C}b', 12)).toBe('a\u{200C}b');
  expect(cleanText('a\u{200D}b', 12)).toBe('a\u{200D}b');
  expect(cleanText('a\tb\nc', 12)).toBe('a b c');
});

test('stacked combining marks are capped per grapheme (Zalgo is reduced and short)', () => {
  const zalgo = Array.from({ length: 12 }, () => 'a' + '\u{0301}\u{0302}\u{0303}\u{0304}\u{0305}'.repeat(400)).join('');
  const out = cleanText(zalgo, 12);
  expect(graphemes(out).length).toBeLessThanOrEqual(12);
  expect(out.length).toBeLessThanOrEqual(12 * (1 + MARKS_PER_GRAPHEME));
  for (const g of graphemes(out)) expect((g.match(/\p{M}/gu) ?? []).length).toBeLessThanOrEqual(MARKS_PER_GRAPHEME);
  // ordinary marks survive: é written as e + U+0301 stays (NFC composes it)
  expect(cleanText('e\u{0301}', 12)).toBe('é');
});

test('a 1 MB string is cut quickly', () => {
  const big = 'x'.repeat(1_000_000);
  const started = performance.now();
  const out = cleanText(big, 12);
  expect(performance.now() - started).toBeLessThan(50);
  expect(out).toBe('x'.repeat(12));
});

test('graphemes splits user-perceived characters and can stop early', () => {
  expect(graphemes('a👨‍👩‍👧‍👦b')).toEqual(['a', '👨‍👩‍👧‍👦', 'b']);
  expect(graphemes('abcdef', 2)).toEqual(['a', 'b']);
  expect(graphemes('')).toEqual([]);
});

test('without Intl.Segmenter, graphemes falls back to code points', () => {
  vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
  try {
    expect(graphemes('a😀b')).toEqual(['a', '😀', 'b']);
    expect(cleanText('  小满 ', 12)).toBe('小满');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('lone surrogates are dropped anywhere; real pairs (emoji) are kept; the result is well-formed', () => {
  const wellFormed = (s: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
  expect(cleanText('a\uD800b', 12)).toBe('ab');
  expect(cleanText('a\uDC00b', 12)).toBe('ab');
  expect(cleanText('\uDC00\uD800', 12)).toBe('');
  expect(cleanText('a\uD83Cb\uDF84c', 12)).toBe('abc');              // two halves apart are two lone surrogates
  expect(cleanText('🎄\uD800🎄', 12)).toBe('🎄🎄');
  expect(cleanText('x\uDBFF', 12)).toBe('x');
  expect(normalizeWord('Hi\uD800')).toBe('hi');
  for (const s of ['a\uD800b', '\uDFFF🎄\uD800', '🎄'.repeat(30) + '\uD800']) expect(wellFormed(cleanText(s, 12))).toBe(true);
});

test('a cut that would split a pair never leaves half of it', () => {
  const cut = cleanText('🎄'.repeat(200), 2);
  expect(cut).toBe('🎄🎄');
});
