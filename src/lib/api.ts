// Browser client for our own API (relative URLs only). Every failure becomes an ApiError whose code
// has a message under `error.<code>` in src/shared/messages.
import { rememberOwner } from './browserStore';
import type { Locale } from '@/shared/messages';
import type { PageDisplay, PublicGift, PublicPage } from '@/shared/types';

export class ApiError extends Error {
  constructor(public code: string, public status: number) {
    super(code);
    this.name = 'ApiError';
  }
}

/** Every request gives up after this long (a stalled network must not leave a button busy forever)… */
const TIMEOUT_MS = 20_000;
/** …except the multipart uploads, which carry a picture. */
export const UPLOAD_TIMEOUT_MS = 45_000;

/**
 * Fetches and parses JSON. A 2xx must carry a JSON object (else ApiError('internal')), except that a
 * 204 resolves with `null` when `o.empty` says the call expects no body. A request (body included) that takes longer
 * than `o.timeoutMs` is ApiError('network'); an abort by the caller's own signal rejects as the abort.
 * A plain AbortController and setTimeout, not AbortSignal.timeout/any: older in-app browsers lack those.
 */
export async function request<T>(url: string, init: RequestInit = {}, o: { empty?: boolean; timeoutMs?: number } = {}): Promise<T> {
  const outer = init.signal;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? TIMEOUT_MS);
  const onAbort = () => ctl.abort();
  if (outer?.aborted) ctl.abort(); else outer?.addEventListener('abort', onAbort);
  const timedOut = () => ctl.signal.aborted && !outer?.aborted;
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: ctl.signal });
    } catch (e) {
      if (outer?.aborted) throw e;
      throw new ApiError('network', 0);
    }
    // The host refuses bodies over 4.5 MB before our code runs, so 413 can only mean "picture too big".
    if (res.status === 413) throw new ApiError('bad_image', 413);
    if (res.ok && res.status === 204 && o.empty) return null as T;
    let body: unknown = undefined;
    try { body = await res.json(); } catch { /* not JSON: handled below */ }
    if (timedOut()) throw new ApiError('network', 0);
    const isObject = typeof body === 'object' && body !== null;
    if (!res.ok) {
      const code = isObject && typeof (body as { error?: unknown }).error === 'string' ? (body as { error: string }).error : 'internal';
      throw new ApiError(code, res.status);
    }
    if (!isObject) throw new ApiError('internal', res.status);
    return body as T;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  }
}

const postJson = <T>(url: string, body: unknown): Promise<T> =>
  request<T>(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/**
 * Creates a page and remembers its owner token in localStorage['owner:' + slug] (and the slug as the newest page this
 * browser owns). `ref`: the page this one was made from (「我也要一顶」), already checked for the slug shape.
 */
export async function createPage(name: string, avatar: Blob, locale?: Locale, ref?: string): Promise<{ page: PublicPage; ownerToken: string }> {
  const form = new FormData();
  form.set('name', name);
  form.set('avatar', avatar, 'avatar.jpg');
  if (locale) form.set('locale', locale);
  if (ref) form.set('ref', ref);
  const out = await request<{ page: PublicPage; ownerToken: string }>('/api/pages', { method: 'POST', body: form }, { timeoutMs: UPLOAD_TIMEOUT_MS });
  if (typeof out.page?.slug !== 'string' || typeof out.ownerToken !== 'string') throw new ApiError('internal', 201);
  rememberOwner(out.page.slug, out.ownerToken);
  return out;
}

/** A fresh read of a page, with what this browser may do on it (`viewer`). */
export function getPage(slug: string): Promise<PublicPage> {
  return request<PublicPage>('/api/pages/' + encodeURIComponent(slug), { cache: 'no-store' });
}

/** The owner deletes their page (the token from localStorage['owner:' + slug]). */
export function deletePage(slug: string, ownerToken: string): Promise<null> {
  return request<null>('/api/pages/' + encodeURIComponent(slug), { method: 'DELETE', headers: { 'x-owner-token': ownerToken } }, { empty: true });
}

export function sendGift(slug: string, body: { hatId: string; giverName: string; message: string }): Promise<PublicGift> {
  return postJson<PublicGift>('/api/pages/' + encodeURIComponent(slug) + '/gifts', body);
}

/** Records a report; the server never hides a gift because of reports (it always answers `{ hidden: false }`). */
export function reportGift(giftId: string): Promise<{ hidden: false }> {
  return postJson<{ hidden: false }>('/api/report', { giftId });
}

export function reportPage(slug: string): Promise<{ hidden: false }> {
  return postJson('/api/report', { slug });
}

/** The page owner takes a hat off their page (the token from localStorage['owner:' + slug]). */
export function removeGift(slug: string, giftId: string, ownerToken: string): Promise<null> {
  const url = '/api/pages/' + encodeURIComponent(slug) + '/gifts/' + encodeURIComponent(giftId);
  return request<null>(url, { method: 'DELETE', headers: { 'x-owner-token': ownerToken } }, { empty: true });
}

/**
 * Whether `ownerToken` owns the page (a manage link is checked before it is stored): `owner` for a 204, `not_owner`
 * only for the server's definite 403, `unknown` for anything else (offline, timeout, 429, 5xx): then nothing is known
 * and the key must not be given up.
 */
export type OwnerCheck = 'owner' | 'not_owner' | 'unknown';
export async function verifyOwner(slug: string, ownerToken: string): Promise<OwnerCheck> {
  try {
    const url = '/api/pages/' + encodeURIComponent(slug) + '/owner';
    await request<null>(url, { method: 'POST', headers: { 'x-owner-token': ownerToken } }, { empty: true });
    return 'owner';
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? 'not_owner' : 'unknown';
  }
}

/** The owner sets the worn hats, bottom to top; resolves with the ids the server stored. */
export async function setWorn(slug: string, ownerToken: string, worn: string[]): Promise<string[]> {
  const url = '/api/pages/' + encodeURIComponent(slug) + '/worn';
  const out = await request<{ worn?: unknown }>(url, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-owner-token': ownerToken },
    body: JSON.stringify({ worn }),
  });
  if (!Array.isArray(out.worn) || !out.worn.every((id) => typeof id === 'string')) throw new ApiError('internal', 200);
  return out.worn as string[];
}

export type TrackKind = 'share' | 'save' | 'card' | 'want';

/** Counts a share, save, card or want on the page. Fire-and-forget: never throws, never rejects. */
export function track(kind: TrackKind, slug: string): void {
  try {
    request<null>('/api/track', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind, slug }),
      keepalive: true,                   // a share or save may navigate away right after
    }, { empty: true }).catch(() => {});
  } catch { /* nothing to do: counting is best-effort */ }
}

/** The operator enters the key: true when this browser now carries the operator cookie, false for a wrong key (404). */
export async function adminLogin(key: string): Promise<boolean> {
  try {
    await request<null>('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }) }, { empty: true });
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return false;
    throw e;
  }
}

/** Signed owner choices only. Never include a management token in URLs or local diagnostics. */
export async function saveDisplay(slug: string, token: string, display: PageDisplay): Promise<PageDisplay> {
  const result = await request<{ display: PageDisplay }>('/api/pages/' + encodeURIComponent(slug) + '/display', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-owner-token': token },
    body: JSON.stringify(display),
  });
  if (!Array.isArray(result.display?.featured)) throw new ApiError('internal', 200);
  return result.display;
}
