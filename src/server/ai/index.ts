import { env } from '../env';
import { withBlocklist } from './blocklist';
import { mockAI } from './mock';
import { openaiCardWriter } from './cardWriter';
import { fuseWithOpenAI, openaiAnalyzer, openaiHatMaker, openaiModerator, openaiOutpainter } from './openai';
import type { AI } from './types';

export type { AI, Analyzer, HatMaker, Moderator } from './types';

let cached: AI | null = null;

export function getAI(): AI {
  if (cached) return cached;
  if (env.ai === 'openai') {
    const key = env.openaiKey;
    cached = {
      writeCard: openaiCardWriter(key), analyzer: openaiAnalyzer(key), makers: [openaiHatMaker(key)],
      moderator: withBlocklist(openaiModerator(key)), outpaint: openaiOutpainter(key),
      fuse: (frame, signal, reference) => fuseWithOpenAI(key, frame, signal, reference),
    };
  } else {
    const m = mockAI();
    cached = { ...m, moderator: withBlocklist(m.moderator) };
  }
  return cached;
}

/** Tests only: swap in a stub set (or null to rebuild from env on the next getAI()). */
export function setAIForTests(ai: AI | null): void {
  cached = ai;
}
