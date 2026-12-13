import type { HatCopy } from '@/shared/types';
import { billingDevice } from './personalScope';
import { sourceWord } from './public';
import { getAI } from './ai';
import { errorKind, type CardTheme } from './ai/types';
import { admitHatCopy } from './limits';
import type { HatRow } from './repo/types';

// Only the already-moderated word or four public design fields. Never include a picture,
// free-form visual analysis, device/recipient info, or a note in the writing request.
function cardTheme(hat: HatRow): CardTheme {
  if (hat.source === 'word') return { word: sourceWord(hat.sourceHash) ?? '' };
  const { pattern, topper, body, brim } = hat.spec;
  return { pattern, topper, body, brim };
}

/** Optional work shares the render, not the image's budget reservation or error path. */
export async function makeHatCopy(hat: HatRow, deadline: number): Promise<HatCopy | undefined> {
  const { writeCard, moderator } = getAI();
  const remaining = Math.min(9_000, deadline - Date.now());
  if (!writeCard || hat.source === 'preset' || remaining < 1_500) return;
  const signal = AbortSignal.timeout(remaining);
  // Admission may not support cancellation. Neither a stalled RPC nor a slow provider
  // should delay the image past the deadline or start new work after it.
  const timeout = new Promise<undefined>(resolve => signal.addEventListener('abort', () => resolve(undefined), { once: true }));
  const write = async () => {
    if (!await admitHatCopy(billingDevice(hat.deviceId)) || signal.aborted) return;
    const card = await writeCard(cardTheme(hat), signal);
    if (signal.aborted) return;
    const text = [...card['zh-CN'], ...card.en].join('\n');
    const checked = await moderator.check({ text }, signal);
    if (checked.ok && !signal.aborted) return card;
  };
  try { return await Promise.race([write(), timeout]); }
  catch (e) {
    console.warn('hat copy skipped', { error: errorKind(e) });
    return;
  }
}
