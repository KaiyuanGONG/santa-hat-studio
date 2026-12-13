import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { env } from './env';

const COOKIE = 'did';
const MAX_AGE_S = 31_536_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Device = { id: string; ipHash: string; setCookie: string | null };

// One secret, two domains: a cookie signature can never be replayed as an IP hash or the other way round.
function sign(id: string): string {
  return createHmac('sha256', env.deviceSecret).update('did:' + id).digest('base64url');
}

function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

/** The (decoded, unquoted) value of cookie `name` in a Cookie header, else null. */
export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0 || part.slice(0, eq).trim() !== name) continue;
    let value = part.slice(eq + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    return safeDecode(value);
  }
  return null;
}

/** The device id inside a correctly signed cookie value, else null. */
function verify(value: string | null): string | null {
  if (!value) return null;
  const dot = value.indexOf('.');
  if (dot < 0) return null;
  const id = value.slice(0, dot);
  if (!UUID.test(id)) return null;
  const given = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(sign(id));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return id;
}

function hashIp(req: Request): string {
  const first = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  return createHmac('sha256', env.deviceSecret).update('ip:' + first).digest('hex').slice(0, 16);
}

/** The device id in the request's signed cookie, read-only: null when it is absent or invalid (nothing is minted). */
export function readDeviceId(req: Request): string | null {
  return verify(readCookie(req.headers.get('cookie'), COOKIE));
}

/** The device id inside a signed cookie value as Next's `cookies()` gives it (already decoded), else null. */
export function deviceIdFromCookie(value: string | undefined): string | null {
  return verify(value ?? null);
}

/** The name of the device cookie. */
export const DEVICE_COOKIE = COOKIE;

export function getDevice(req: Request): Device {
  const ipHash = hashIp(req);
  const existing = verify(readCookie(req.headers.get('cookie'), COOKIE));
  if (existing) return { id: existing, ipHash, setCookie: null };
  const id = randomUUID();
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const setCookie = `${COOKIE}=${id}.${sign(id)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE_S}${secure}`;
  return { id, ipHash, setCookie };
}

/** Appends the device cookie (when new) without dropping existing headers or cookies. */
export function withDevice(res: Response, d: { setCookie: string | null }): Response {
  if (!d.setCookie) return res;
  const headers = new Headers(res.headers);
  headers.append('set-cookie', d.setCookie);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
