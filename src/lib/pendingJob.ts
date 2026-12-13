import { HAT_ROUTE_MS } from '@/shared/limits';
import { readTab, writeTab } from './browserStore';

const key = (slug: string) => 'pending-hat:' + slug;
const ttl = 24 * 60 * 60 * 1000;

export function rememberJob(slug: string, id: string | null): void {
  writeTab(key(slug), id ? Date.now() + ':' + id : null);
}

export function pendingJob(slug: string): string | null {
  const match = /^(\d+):([a-zA-Z0-9_-]{1,128})$/.exec(readTab(key(slug)) ?? '');
  if (!match) return null;
  const age = Date.now() - Number(match[1]);
  return age >= 0 && age < ttl ? match[2] : null;
}

/** A receipt can predate the job row (moderation, upload or a dropped response). */
export function pendingUntil(slug: string): number {
  const startedAt = Number(readTab(key(slug))?.split(':')[0]);
  return Number.isFinite(startedAt) ? startedAt + HAT_ROUTE_MS : 0;
}
