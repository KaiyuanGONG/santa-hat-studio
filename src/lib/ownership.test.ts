import { dropHash, isSlugShape, latestOwnedSlug, manageLink, OWNER_LATEST, ownerKeyFromHash, plainPageUrl, refFromSearch } from './ownership';

test('ownerKeyFromHash: only a #k= fragment with a token-shaped value', () => {
  expect(ownerKeyFromHash('#k=abc')).toBe('abc');
  expect(ownerKeyFromHash('#k=AbC-_09xyz')).toBe('AbC-_09xyz');
  for (const other of ['', '#', '#k=', '#admin', '#k', 'k=abc', '#K=abc', '#k=abc&x=1', '#k=a b', '#x=abc', '#k=' + 'a'.repeat(129)]) {
    expect(ownerKeyFromHash(other)).toBeNull();
  }
});

test('the manage link carries the token in the fragment only; the plain URL never does', () => {
  const link = manageLink('https://hat.example', 'abcdefghjk', 'tok-en_1');
  expect(link).toBe('https://hat.example/p/abcdefghjk#k=tok-en_1');
  expect(new URL(link).search).toBe('');
  expect(plainPageUrl('https://hat.example/p/abcdefghjk#k=tok-en_1')).toBe('https://hat.example/p/abcdefghjk');
  expect(plainPageUrl('https://hat.example/p/abcdefghjk')).toBe('https://hat.example/p/abcdefghjk');
  expect(plainPageUrl('https://hat.example/p/abcdefghjk?from=singlemessage&isappinstalled=0')).toBe('https://hat.example/p/abcdefghjk');
  expect(plainPageUrl('https://hat.example/p/abcdefghjk?x=1#k=tok')).toBe('https://hat.example/p/abcdefghjk');
});

test('slug shape: 7 or 10 characters of the slug alphabet', () => {
  for (const ok of ['abc2345', 'abcdefghjk']) expect(isSlugShape(ok)).toBe(true);
  for (const bad of ['', 'singlemessage', 'abcdefgh', 'ABCDEFG', 'abcdefi', 'latest', 'abc 2345']) expect(isSlugShape(bad)).toBe(false);
});

test('refFromSearch passes `from` on only when it has the slug shape', () => {
  expect(refFromSearch('?from=abcdefghjk')).toBe('abcdefghjk');
  expect(refFromSearch('?x=1&from=abc2345')).toBe('abc2345');
  expect(refFromSearch('?from=singlemessage')).toBeUndefined();   // what WeChat appends to shared links
  expect(refFromSearch('')).toBeUndefined();
  expect(refFromSearch('?from=')).toBeUndefined();
});

function fakeStorage(entries: Record<string, string>): Pick<Storage, 'getItem' | 'key' | 'length'> {
  const keys = Object.keys(entries);
  return { length: keys.length, key: i => keys[i] ?? null, getItem: k => entries[k] ?? null };
}

test('latestOwnedSlug: the newest page this browser owns', () => {
  expect(latestOwnedSlug(fakeStorage({}))).toBeNull();
  expect(latestOwnedSlug(fakeStorage({ muted: '1', 'guide:owner': '1' }))).toBeNull();
  // owner:latest names it, when this browser still holds that page's token
  expect(latestOwnedSlug(fakeStorage({ 'owner:abc2345': 't1', 'owner:abcdefghjk': 't2', [OWNER_LATEST]: 'abc2345' }))).toBe('abc2345');
  // a stale owner:latest (the page was deleted here) falls back to a page that is still owned
  expect(latestOwnedSlug(fakeStorage({ 'owner:abcdefghjk': 't2', [OWNER_LATEST]: 'abc2345' }))).toBe('abcdefghjk');
  // no owner:latest (pages made before it existed): any owned page
  expect(latestOwnedSlug(fakeStorage({ 'owner:abcdefghjk': 't2', 'owner:nonsense!': 'x' }))).toBe('abcdefghjk');
});

describe('dropHash', () => {
  /** A stand-in window: replaceState updates the location like a browser; `patched` mimics Next's own replaceState. */
  function fakeWindow(href: string, patched: boolean) {
    const calls: { state: unknown; url: string }[] = [];
    const u = new URL(href);
    const location = { pathname: u.pathname, search: u.search, hash: u.hash };
    const replace = (state: unknown, _t: string, url?: string | URL | null) => {
      calls.push({ state, url: String(url) });
      const n = new URL(String(url), 'https://hat.example' + location.pathname);
      location.pathname = n.pathname; location.search = n.search; location.hash = n.hash;
    };
    class Hist { state: unknown = { __NA: true }; }
    (Hist.prototype as unknown as { replaceState: typeof replace }).replaceState = replace;
    const history = new Hist() as unknown as History;
    if (patched) Object.defineProperty(history, 'replaceState', { value: replace, configurable: true, writable: true });
    return { w: { location, history }, calls, location, patch: () => Object.defineProperty(history, 'replaceState', { value: replace, configurable: true, writable: true }) };
  }
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('no fragment: nothing is touched', () => {
    const f = fakeWindow('https://hat.example/p/abc2345', false);
    dropHash(f.w); vi.advanceTimersByTime(5000);
    expect(f.calls).toEqual([]);
  });

  test('router listening (a hash change on a live page): one replace, with no state of its own', () => {
    const f = fakeWindow('https://hat.example/p/abc2345?x=1#k=tok', true);
    dropHash(f.w); vi.advanceTimersByTime(5000);
    expect(f.calls).toEqual([{ state: null, url: '/p/abc2345?x=1' }]);
    expect(f.location.hash).toBe('');
  });

  test('before the router listens: cleaned at once, then replaced with the same clean URL once it listens', () => {
    const f = fakeWindow('https://hat.example/p/abc2345#k=tok', false);
    dropHash(f.w);
    expect(f.calls).toEqual([{ state: { __NA: true }, url: '/p/abc2345' }]);   // synchronous: nothing reads the token after this
    expect(f.location.hash).toBe('');
    vi.advanceTimersByTime(200);
    expect(f.calls).toHaveLength(1);                                           // not yet: the router does not listen
    f.patch();
    vi.advanceTimersByTime(60);
    expect(f.calls).toEqual([{ state: { __NA: true }, url: '/p/abc2345' }, { state: null, url: '/p/abc2345' }]);
    vi.advanceTimersByTime(5000);
    expect(f.calls).toHaveLength(2);
    expect(f.calls.every(c => !c.url.includes('#'))).toBe(true);              // never re-adds anything
  });

  test('the delayed call is skipped when the page moved on or a new fragment arrived', () => {
    const a = fakeWindow('https://hat.example/p/abc2345#k=tok', false);
    dropHash(a.w);
    a.location.pathname = '/';                                                 // navigated away
    a.patch(); vi.advanceTimersByTime(5000);
    expect(a.calls).toHaveLength(1);
    const b = fakeWindow('https://hat.example/p/abc2345#k=tok', false);
    dropHash(b.w);
    b.location.hash = '#admin';
    b.patch(); vi.advanceTimersByTime(5000);
    expect(b.calls).toHaveLength(1);
    const c = fakeWindow('https://hat.example/p/abc2345#k=tok', false);       // the router never listens: it gives up
    dropHash(c.w); vi.advanceTimersByTime(60_000);
    expect(c.calls).toHaveLength(1);
  });
});
