// The worn list's one rule for a hat put on, shared by the server (a new gift) and the page (a gift sent, a wear toggle).
import { MAX_WORN } from '@/shared/limits';

/** `worn` (bottom first) with `id` put on top: it appears once, and past MAX_WORN the bottom ones leave. */
export const wearOnTop = (worn: string[], id: string): string[] => [...worn.filter(w => w !== id), id].slice(-MAX_WORN);

/** The ids that `wearOnTop(worn, id)` takes off the head. */
export const pushedOff = (worn: string[], id: string): string[] => {
  const kept = new Set(wearOnTop(worn, id));
  return worn.filter(w => !kept.has(w));
};
