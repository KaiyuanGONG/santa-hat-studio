import { isSlug as isSlugShape } from '@/shared/slug';

// Owning a page without an account: the owner token kept in localStorage['owner:<slug>'], and the manage link
// `/p/<slug>#k=<token>` that carries it to another browser. The token only ever travels in the URL fragment (never
// sent to a server by the browser), in localStorage and in the `x-owner-token` header.

/** localStorage key of the slug of the page this browser made or restored most recently. */
export const OWNER_LATEST = 'owner:latest';
/** sessionStorage key set by the home screen right after creating a page: the manage link is shown once on arrival. */
export const createdKey = (slug: string): string => 'created:' + slug;
/** sessionStorage key set just before WeChat reloads a manage link at its plain address: the welcome is said after it. */
export const restoredKey = (slug: string): string => 'restored:' + slug;

export { isSlugShape };

/** The owner token in a manage link's fragment (`#k=<token>`), or null for any other fragment. */
export function ownerKeyFromHash(hash: string): string | null {
  const m = /^#k=([A-Za-z0-9_-]{1,128})$/.exec(hash);
  return m ? m[1]! : null;
}

/** The manage link: the page URL with the token in the fragment. */
export const manageLink = (origin: string, slug: string, token: string): string => `${origin}/p/${slug}#k=${token}`;

/**
 * A page URL without its fragment (a manage link's key) or query (WeChat's `?from=singlemessage…`): origin + path. What
 * is shared, copied for friends, put in a share card's QR code or counted is always this.
 */
export const plainPageUrl = (href: string): string => href.split('#')[0]!.split('?')[0]!;

/** The page a new page was made from (`?from=<slug>` on the home screen), when it has the slug shape. */
export function refFromSearch(search: string): string | undefined {
  const v = new URLSearchParams(search).get('from');
  return v && isSlugShape(v) ? v : undefined;
}

/** The newest page this browser owns: owner:latest while its token is still here, else any `owner:<slug>`. */
export function latestOwnedSlug(store: Pick<Storage, 'getItem' | 'key' | 'length'>): string | null {
  const latest = store.getItem(OWNER_LATEST);
  if (latest && isSlugShape(latest) && store.getItem('owner:' + latest)) return latest;
  let found: string | null = null;
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k?.startsWith('owner:') && isSlugShape(k.slice(6)) && store.getItem(k)) found = k.slice(6);
  }
  return found;
}

/** The parts of `window` dropHash touches (a stand-in in unit tests). */
export type HashWindow = { location: Pick<Location, 'pathname' | 'search' | 'hash'>; history: Pick<History, 'state' | 'replaceState'> };

/** Next's router has installed its own replaceState on the history object (it then follows replaceState calls). */
const routerListens = (h: object): boolean => Object.prototype.hasOwnProperty.call(h, 'replaceState');
const SYNC_EVERY_MS = 50, SYNC_TRIES = 40;

/**
 * Removes the fragment from the address bar without a navigation, replacing the history entry that carried it (so
 * going back never shows it again). Before Next's router has hydrated, its own idea of the URL still holds the
 * fragment and it would write it back on its next history write; so once the router listens, the same clean URL is
 * replaced once more for it to follow. That second call never changes the address bar and never adds anything; it is
 * skipped when the page has moved on or a new fragment arrived meanwhile.
 */
export function dropHash(w: HashWindow = window): void {
  const { location: loc, history: h } = w;
  if (!loc.hash) return;
  const clean = loc.pathname + loc.search;
  if (routerListens(h)) { h.replaceState(null, '', clean); return; }   // the router follows a call without its own state
  h.replaceState(h.state, '', clean);
  const sync = (n: number) => setTimeout(() => {
    if (loc.pathname + loc.search !== clean || loc.hash) return;      // moved on, or a new fragment (handled on its own)
    if (routerListens(h)) h.replaceState(null, '', clean);
    else if (n < SYNC_TRIES) sync(n + 1);
  }, SYNC_EVERY_MS);
  sync(0);
}
