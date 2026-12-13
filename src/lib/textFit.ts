// Text that never overflows a width: lines chosen by size and line count, cut with '…' only when nothing fits. Pure
// (the width comes from a `measure` callback, a canvas's measureText in the browser).
import { graphemes } from '@/shared/text';


/** The width of `text` at `px` (one font family and weight). */
export type Measure = (text: string, px: number) => number;
export interface FitTry { lines: number; px: number; minPx: number }
export interface Fitted { lines: string[]; px: number }

const CLOSING = /^[，。、：；！？」』）》〉,.;:!?)\]…%]$/u;
const OPENING = /^[「『（《〈(\[]$/u;
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const WORDISH = /^[\p{L}\p{N}'’\-_]$/u;
const endsWord = (t: string): boolean => { const last = graphemes(t).pop() ?? ''; return WORDISH.test(last) && !WIDE.test(last); };

/** Pieces a line may break between: words of Latin text, single CJK characters (closing punctuation stays with the one before, opening with the one after), spaces. */
export function breakTokens(text: string): string[] {
  const out: string[] = [];
  let pre = '';
  for (const ch of graphemes(text)) {
    const last = out.length - 1;
    if (/^\s+$/u.test(ch)) { if (pre) { out.push(pre); pre = ''; } out.push(' '); continue; }
    if (OPENING.test(ch)) { pre += ch; continue; }
    if (!pre && last >= 0 && out[last] !== ' ' && (CLOSING.test(ch) || (WORDISH.test(ch) && !WIDE.test(ch) && endsWord(out[last]!)))) { out[last] += ch; continue; }
    out.push(pre + ch); pre = '';
  }
  if (pre) out.push(pre);
  return out;
}

/** `text` cut (by graphemes) and ended with '…' so it fits `maxW` at `px`; unchanged when it fits. */
export function ellipsize(measure: Measure, text: string, px: number, maxW: number): string {
  if (measure(text, px) <= maxW) return text;
  const g = graphemes(text);
  while (g.length && measure(g.join('').trimEnd() + '…', px) > maxW) g.pop();
  return g.join('').trimEnd() + '…';
}

/** The split of `tokens` into `k` lines whose widest line is narrowest (a break after punctuation counts a little in its favour). */
function bestSplit(measure: Measure, tokens: string[], k: number, px: number, maxW: number): { lines: string[]; widest: number } | null {
  const n = tokens.length;
  if (n < k) return null;
  const line = (a: number, b: number) => tokens.slice(a, b).join('').trim();
  let best: { lines: string[]; widest: number; cost: number } | null = null;
  const tryCuts = (cuts: number[]) => {
    const edges = [0, ...cuts, n], lines = edges.slice(1).map((b, i) => line(edges[i]!, b));
    if (lines.some(l => !l)) return;
    const widest = Math.max(...lines.map(l => measure(l, px)));
    const bonus = cuts.filter(c => CLOSING.test(graphemes(tokens[c - 1]!).pop() ?? '')).length * maxW * 0.12;
    const cost = widest - bonus;
    if (!best || cost < best.cost) best = { lines, widest, cost };
  };
  if (k === 1) tryCuts([]);
  else if (k === 2) for (let i = 1; i < n; i++) tryCuts([i]);
  else for (let i = 1; i < n; i++) for (let j = i + 1; j < n; j++) tryCuts([i, j]);
  const b = best as { lines: string[]; widest: number } | null;
  return b ? { lines: b.lines, widest: b.widest } : null;
}

/**
 * `text` in as few lines as the tries allow, as large as fits `maxW`: each try (a line count with a starting and a
 * smallest size) shrinks in 2 px steps before the next is tried. When nothing fits, the last try's smallest size is
 * used and the text is cut with '…' (a word too long for a line is cut too). Every line fits `maxW`.
 */
export function fitLines(measure: Measure, text: string, maxW: number, tries: FitTry[]): Fitted {
  const tokens = breakTokens(text.trim());
  for (const tr of tries) {
    for (let px = tr.px; px >= tr.minPx; px -= 2) {
      const split = bestSplit(measure, tokens, tr.lines, px, maxW);
      if (split && split.widest <= maxW) return { lines: split.lines, px };
    }
  }
  const last = tries[tries.length - 1] ?? { lines: 1, px: 16, minPx: 16 }, px = last.minPx;
  // Greedy: fill each line, the last one takes the rest and is cut to fit.
  const lines: string[] = [];
  let i = 0;
  while (lines.length < last.lines - 1 && i < tokens.length) {
    let cur = '';
    while (i < tokens.length && measure((cur + tokens[i]).trim(), px) <= maxW) cur += tokens[i++];
    if (!cur.trim()) { cur = ellipsize(measure, tokens[i]!.trim(), px, maxW); i++; }   // one word wider than a line
    lines.push(cur.trim());
  }
  const rest = tokens.slice(i).join('').trim();
  if (rest) lines.push(ellipsize(measure, rest, px, maxW));
  return { lines: lines.filter(Boolean), px };
}
