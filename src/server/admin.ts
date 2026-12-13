import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { ADMIN_KEY_MIN_LENGTH, IP_ADMIN_TRIES_PER_HOUR } from '@/shared/limits';
import { readCookie } from './device';
import { env } from './env';
import { AppError } from './errors';
import { admitAttempt, HOUR_MS } from './limits';

// The operator's key (spec-2 §8). Possession of `ADMIN_KEY` is proven once (`POST /api/admin`); the browser then
// carries a cookie that is an HMAC of the key, so changing the key invalidates every old cookie. The key itself is
// never stored in a cookie and never logged.

const COOKIE = 'adm';
const MAX_AGE_S = 2_592_000;
/** The name of the operator cookie. */
export const ADMIN_COOKIE = COOKIE;

let warnedShort = false;

/** The usable key: empty when unset or too short (one warning for a short key, without the value). */
function adminKey(): string {
  const key = env.adminKey;
  if (key.length > 0 && key.length < ADMIN_KEY_MIN_LENGTH) {
    if (!warnedShort) {
      warnedShort = true;
      console.warn(`ADMIN_KEY is shorter than ${ADMIN_KEY_MIN_LENGTH} characters and is ignored`);
    }
    return '';
  }
  return key;
}

/** Whether the operator key is configured (the admin route answers 404 when it is not). */
export const adminEnabled = (): boolean => adminKey() !== '';

// One secret, separate domains: `adm:` never collides with the device cookie (`did:`) or the IP hash (`ip:`).
const cookieValue = (key: string): string => createHmac('sha256', env.deviceSecret).update('adm:' + key).digest('base64url');

/** The Set-Cookie header that marks this browser as the operator's. Only call it when `adminEnabled()`. */
export function adminCookie(): string {
  const key = adminKey();
  if (!key) throw new Error('adminCookie: ADMIN_KEY is not set');
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE}=${cookieValue(key)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE_S}${secure}`;
}

/** Whether a cookie value (as Next's `cookies()` gives it) is the current operator cookie; false without a key. */
export function isAdminCookie(value: string | null | undefined): boolean {
  const key = adminKey();
  if (!key || !value) return false;
  const given = Buffer.from(value);
  const expected = Buffer.from(cookieValue(key));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Whether the request carries the current operator cookie; false when `ADMIN_KEY` is unset. */
export function isAdmin(req: Request): boolean {
  return isAdminCookie(readCookie(req.headers.get('cookie'), COOKIE));
}

const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

/**
 * One login attempt: admitted first (`admin_try`, IP_ADMIN_TRIES_PER_HOUR per network per hour, right or wrong), then
 * the key compared in constant time on equal-length digests. False for no configured key, a refusal by the cap, or a
 * wrong key: the caller answers all three alike.
 */
export async function checkAdminKey(o: { key: unknown; device: string; ipHash: string }): Promise<boolean> {
  const key = adminKey();
  if (!key) return false;
  try {
    await admitAttempt({ rule: 'ip_admin', kind: 'admin_try', max: IP_ADMIN_TRIES_PER_HOUR, sinceMs: HOUR_MS, ipHash: o.ipHash, device: o.device });
  } catch (e) {
    if (e instanceof AppError && e.code === 'rate_limited') return false;
    throw e;
  }
  if (typeof o.key !== 'string') return false;
  return timingSafeEqual(digest(o.key), digest(key));
}
