import type { FusionStatus } from '@/shared/fusion';
import { DAY_MS } from './limits';
import { getRepo } from './repo';

const lifetime = 400 * DAY_MS; // longer than the signed browser cookie
export const completed = (deviceId: string) => ({ kind: 'fusion_done', deviceId, sinceMs: lifetime });
const rewarded = (deviceId: string) => ({ kind: 'fusion_friend', deviceId, sinceMs: lifetime });

function count(value: string | undefined) {
  return value && /^([0-9]|1[0-9]|20)$/.test(value) ? Number(value) : undefined;
}

export function fusionPolicy() {
  const base = count(process.env.SANTA_FUSION_BASE);
  const bonus = count(process.env.SANTA_FUSION_BONUS);
  const enabled = process.env.SANTA_ENABLE_FUSION === '1' && base !== undefined && bonus !== undefined && base + bonus > 0;
  return { enabled, base: enabled ? base : 0, bonus: enabled ? bonus : 0 };
}

export async function fusionBalance(deviceId: string | null): Promise<{ used: number; status: FusionStatus }> {
  const { enabled, base, bonus } = fusionPolicy();
  if (!deviceId || !enabled) return { used: 0, status: { enabled, remaining: base, bonus, earned: false } };
  const db = getRepo();
  const [used, friends] = await Promise.all([
    db.countEvents(completed(deviceId)), bonus ? db.countEvents(rewarded(deviceId)) : 0,
  ]);
  const earned = friends > 0;
  return { used, status: { enabled, remaining: Math.max(0, base + (earned ? bonus : 0) - used), bonus, earned } };
}

/** A real, non-operator send unlocks one bonus per recipient browser across
 * all its pages. Replaying a receipt can repair a missed award, never double it. */
export async function rewardFriend(deviceId: string) {
  if (!fusionPolicy().bonus) return;
  await getRepo().admit({
    checks: [{ name: 'already_received', ...rewarded(deviceId), max: 1 }],
    event: { kind: 'fusion_friend', deviceId },
  });
}
