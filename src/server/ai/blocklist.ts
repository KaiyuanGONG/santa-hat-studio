import { normalizeWord } from '@/shared/text';
import type { Moderator } from './types';

// Seed list (lower-case, normalised). Plan 2 replaces it with a maintained open-source list.
// Matching rules (see withBlocklist): Latin/digit terms match whole tokens (terms of 6+ characters also match
// inside a token); terms with Han characters match as substrings of the text with spaces and punctuation removed,
// so every Han term must be one that cannot sit inside an ordinary phrase (2-character terms are slurs only).
export const BLOCKLIST: string[] = [
  // English slurs and hate terms
  'nigger', 'nigga', 'faggot', 'kike', 'tranny', 'retard', 'nazi', 'heil hitler', 'white power', 'gas chamber', '1488', 'kill yourself', 'kys', 'spic',
  // Chinese slurs and abuse
  '傻逼', '操你妈', '草泥马', '死全家', '黑鬼', '支那人', '支那猪', '去死吧', '婊子', '纳粹',
  // politically sensitive terms (mainland-China audience)
  '法轮功', '六四事件', '八九六四', '天安门事件', '习近平', '台独分子', '台湾独立', '藏独分子', '西藏独立', '疆独分子', '新疆独立', '共匪', '共产党完蛋',
];

const normTerm = (t: string) => normalizeWord(t);
const isLatin = (t: string) => /^[a-z0-9 ]+$/.test(t);
const LATIN = BLOCKLIST.map(normTerm).filter(isLatin);
const HAN = BLOCKLIST.map(normTerm).filter((t) => !isLatin(t)).map((t) => t.replace(/[^\p{L}\p{N}]/gu, ''));

/** Split on non-letters/digits, then merge runs of single Latin/digit characters ("n i g g e r", "n.i.g.g.e.r"). */
function tokens(text: string): string[] {
  const out: string[] = [];
  let run = '';
  const flush = () => {
    if (run) out.push(run);
    run = '';
  };
  for (const tok of text.split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
    if (/^[a-z0-9]$/.test(tok)) run += tok;
    else {
      flush();
      out.push(tok);
    }
  }
  flush();
  return out;
}

function blocked(raw: string): boolean {
  const text = normalizeWord(raw);
  const toks = tokens(text);
  const joined = ` ${toks.join(' ')} `;
  const latin = LATIN.some((term) =>
    term.includes(' ') ? joined.includes(` ${term} `) : toks.some((t) => t === term || (term.length >= 6 && t.includes(term))),
  );
  if (latin) return true;
  const squeezed = text.replace(/[^\p{L}\p{N}]/gu, '');
  return HAN.some((term) => squeezed.includes(term));
}

export function withBlocklist(m: Moderator): Moderator {
  return {
    async check(input, signal) {
      if (input.text && blocked(input.text)) return { ok: false, reason: 'blocklist' };
      return signal ? m.check(input, signal) : m.check(input);
    },
  };
}
