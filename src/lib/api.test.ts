import { makeHat, waitForJob } from './knitApi';
import { adminLogin, ApiError, createPage, deletePage, getPage, removeGift, reportGift, sendGift, setWorn, track, verifyOwner } from './api';
import { PRESETS } from '@/shared/hats/kit';
import type { PublicHat } from '@/shared/types';

const kitHat: PublicHat = { id: 'h1', spec: PRESETS.classic, image: null, status: 'pending', source: 'preset', rarity: 'N' };
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
let store: Record<string, string>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  store = {};
  vi.stubGlobal('localStorage', { setItem: (k: string, v: string) => { store[k] = v; }, getItem: (k: string) => store[k] ?? null });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  try { await p; } catch (e) { if (e instanceof ApiError) return e; throw e; }
  throw new Error('expected a rejection');
}

test('a JSON error body becomes an ApiError with its code and status', async () => {
  fetchMock.mockResolvedValue(json({ error: 'not_found' }, 404));
  const e = await rejection(reportGift('nope'));
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBe('not_found');
  expect(e.status).toBe(404);
  expect(fetchMock.mock.calls[0][0]).toBe('/api/report');
});

test('an error without a readable body is internal', async () => {
  fetchMock.mockResolvedValue(new Response('<html>oops</html>', { status: 502 }));
  const e = await rejection(reportGift('x'));
  expect(e.code).toBe('internal');
  expect(e.status).toBe(502);
});

test('413 from the host means the picture is too big: bad_image', async () => {
  fetchMock.mockResolvedValue(new Response('Request Entity Too Large', { status: 413 }));
  const e = await rejection(createPage('小满', new Blob(['x'], { type: 'image/jpeg' })));
  expect(e.code).toBe('bad_image');
  expect(e.status).toBe(413);
});

/** A fetch that never answers, but rejects (as browsers do) when its signal aborts. */
const hanging = () => fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
  init.signal?.addEventListener('abort', () => reject(new DOMException('The user aborted a request.', 'AbortError')));
}));

test('a request that takes longer than 20 s is a network error', async () => {
  vi.useFakeTimers();
  hanging();
  const p = rejection(sendGift('s1', { hatId: 'h1', giverName: '', message: '' }));
  await vi.advanceTimersByTimeAsync(19_999);
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(2);
  expect(await p).toMatchObject({ code: 'network', status: 0 });
});

test('multipart uploads (page, hat) get 45 s before they are a network error', async () => {
  vi.useFakeTimers();
  hanging();
  const page = rejection(createPage('a', new Blob(['x'])));
  const hat = rejection(makeHat('s1', { type: 'avatar', file: new Blob(['x']) }));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetchMock.mock.calls.every(c => !c[1].signal.aborted)).toBe(true);
  await vi.advanceTimersByTimeAsync(15_001);
  expect(await page).toMatchObject({ code: 'network' });
  expect(await hat).toMatchObject({ code: 'network' });
});

test('a body that stalls past the timeout is a network error too', async () => {
  vi.useFakeTimers();
  fetchMock.mockImplementation(async (_url: string, init: RequestInit) => ({
    ok: true, status: 200,
    json: () => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
  }));
  const p = rejection(reportGift('g1'));
  await vi.advanceTimersByTimeAsync(20_001);
  expect(await p).toMatchObject({ code: 'network' });
});

test('a failed fetch is a network error', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  const e = await rejection(sendGift('s1', { hatId: 'h1', giverName: 'a', message: '' }));
  expect(e.code).toBe('network');
  expect(e.status).toBe(0);
});

test('createPage posts multipart and stores the owner token', async () => {
  const page = { slug: 'abc123', name: '小满' };
  fetchMock.mockResolvedValue(json({ page, ownerToken: 'tok' }, 201));
  const out = await createPage('小满', new Blob(['x'], { type: 'image/jpeg' }));
  expect(out.ownerToken).toBe('tok');
  expect(store['owner:abc123']).toBe('tok');
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/pages');
  expect(init.method).toBe('POST');
  const form = init.body as FormData;
  expect(form.get('name')).toBe('小满');
  expect(form.get('avatar')).toBeInstanceOf(Blob);
  expect(form.get('ref')).toBeNull();
  expect(store['owner:latest']).toBe('abc123');
});

test('createPage sends the page it was made from as the multipart field ref', async () => {
  fetchMock.mockResolvedValue(json({ page: { slug: 'abcdefghjk' }, ownerToken: 'tok' }, 201));
  await createPage('a', new Blob(['x']), 'zh-CN', 'abc2345');
  const form = fetchMock.mock.calls[0][1].body as FormData;
  expect([form.get('locale'), form.get('ref')]).toEqual(['zh-CN', 'abc2345']);
});

test('createPage still resolves when storage is unavailable', async () => {
  vi.stubGlobal('localStorage', { setItem: () => { throw new Error('denied'); } });
  fetchMock.mockResolvedValue(json({ page: { slug: 'abc' }, ownerToken: 'tok' }, 201));
  await expect(createPage('a', new Blob(['x']))).resolves.toMatchObject({ ownerToken: 'tok' });
});

test('makeHat sends the source fields without a cache override', async () => {
  fetchMock.mockImplementation(async () => json({ hat: kitHat, jobId: 'j1', triesLeft: 4 }));   // a fresh body per call
  await makeHat('s1', { type: 'word', word: '暴富' });
  await makeHat('s1', { type: 'preset', id: 'classic' });
  const a = fetchMock.mock.calls[0][1].body as FormData, b = fetchMock.mock.calls[1][1].body as FormData;
  expect([a.get('slug'), a.get('type'), a.get('word'), a.get('fresh')]).toEqual(['s1', 'word', '暴富', null]);
  expect([b.get('type'), b.get('preset'), b.get('fresh')]).toEqual(['preset', 'classic', null]);
  expect([a.get('rarity'), b.get('rarity')]).toEqual([null, null]);
});

test('makeHat sends a forced tier (the operator) as rarity', async () => {
  fetchMock.mockImplementation(async () => json({ hat: kitHat, jobId: 'j1', triesLeft: 4 }));
  await makeHat('s1', { type: 'word', word: '暴富' }, 'UR');
  expect((fetchMock.mock.calls[0][1].body as FormData).get('rarity')).toBe('UR');
});

test('removeGift and deletePage send DELETE with the owner token and expect no body', async () => {
  fetchMock.mockImplementation(async () => new Response(null, { status: 204 }));
  await expect(removeGift('s 1', 'g1', 'tok')).resolves.toBeNull();
  await expect(deletePage('s 1', 'tok')).resolves.toBeNull();
  expect(fetchMock.mock.calls[0][0]).toBe('/api/pages/s%201/gifts/g1');
  expect(fetchMock.mock.calls[1][0]).toBe('/api/pages/s%201');
  for (const [, init] of fetchMock.mock.calls) {
    expect(init.method).toBe('DELETE');
    expect(init.headers).toEqual({ 'x-owner-token': 'tok' });
  }
  fetchMock.mockImplementation(async () => json({ error: 'forbidden' }, 403));
  expect(await rejection(removeGift('s1', 'g1', 'wrong'))).toMatchObject({ code: 'forbidden', status: 403 });
});

test('sendGift and reportGift post JSON with an application/json content type (the server refuses any other)', async () => {
  fetchMock.mockResolvedValueOnce(json({ id: 'g1' }, 201)).mockResolvedValueOnce(json({ hidden: false }));
  await sendGift('s 1', { hatId: 'h1', giverName: 'a', message: 'b' });
  expect(await reportGift('g1')).toEqual({ hidden: false });
  expect(fetchMock.mock.calls[0][0]).toBe('/api/pages/s%201/gifts');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ hatId: 'h1', giverName: 'a', message: 'b' });
  expect(fetchMock.mock.calls[1][0]).toBe('/api/report');
  for (const [, init] of fetchMock.mock.calls) {
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
  }
});

test('createPage and makeHat post FormData with no content type of their own (the browser sets multipart/form-data)', async () => {
  fetchMock
    .mockResolvedValueOnce(json({ page: { slug: 'abc2345' }, ownerToken: 't' }, 201))
    .mockResolvedValueOnce(json({ hat: kitHat, jobId: null, triesLeft: 4 }));
  await createPage('Mia', new Blob(['x']));
  await makeHat('abc2345', { type: 'word', word: 'hi' });
  for (const [, init] of fetchMock.mock.calls) {
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.headers).toBeUndefined();
  }
});

test('waitForJob resolves with the server hat when the job is done', async () => {
  vi.useFakeTimers();
  const ready: PublicHat = { ...kitHat, status: 'ready', image: { url: '/img/x.webp', w: 300, h: 300, ax: 150, ay: 300, bw: 300 } };
  fetchMock.mockResolvedValueOnce(json({ status: 'running', hat: kitHat })).mockResolvedValueOnce(json({ status: 'done', hat: ready }));
  const p = waitForJob('j1');
  await vi.advanceTimersByTimeAsync(3000);
  await expect(p).resolves.toEqual({ hat: ready, settled: true });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[0][0]).toBe('/api/jobs/j1');
});

test('waitForJob resolves with the server hat when the job failed', async () => {
  vi.useFakeTimers();
  const failed: PublicHat = { ...kitHat, status: 'failed' };
  fetchMock.mockResolvedValue(json({ status: 'failed', hat: failed }));
  const p = waitForJob('j1');
  await vi.advanceTimersByTimeAsync(1500);
  await expect(p).resolves.toEqual({ hat: failed, settled: true });
});

test('waitForJob gives up after the timeout and keeps the job resumable', async () => {
  vi.useFakeTimers();
  fetchMock.mockImplementation(async () => json({ status: 'running', hat: kitHat }));
  let done: unknown = null;
  void waitForJob('j1').then(h => { done = h; });
  await vi.advanceTimersByTimeAsync(71_000);
  expect(done).toBeNull();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(done).toEqual({ settled: false, gone: false });
});

test('waitForJob keeps going through network errors and stays resumable when nothing could be read', async () => {
  vi.useFakeTimers();
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  const p = waitForJob('j1', { intervalMs: 100, timeoutMs: 1000 });
  await vi.advanceTimersByTimeAsync(1200);
  await expect(p).resolves.toEqual({ settled: false, gone: false });
  expect(fetchMock.mock.calls.length).toBeGreaterThan(3);
});

test('waitForJob stops when aborted', async () => {
  vi.useFakeTimers();
  fetchMock.mockImplementation(async () => json({ status: 'queued', hat: { ...kitHat, id: 'seen' } }));
  const ac = new AbortController();
  const p = waitForJob('j1', { signal: ac.signal });
  await vi.advanceTimersByTimeAsync(1600);
  ac.abort();
  await expect(p).resolves.toEqual({ settled: false, gone: false });
});

test('a 2xx with a body that is not JSON is internal', async () => {
  fetchMock.mockResolvedValue(new Response('<html>proxy page</html>', { status: 200 }));
  const e = await rejection(reportGift('x'));
  expect(e.code).toBe('internal');
  expect(e.status).toBe(200);
});

test('a 2xx whose JSON is not an object is internal', async () => {
  fetchMock.mockResolvedValue(json(null, 200));
  const e = await rejection(reportGift('x'));
  expect(e.code).toBe('internal');
});

test('createPage rejects on an unreadable 2xx and stores nothing', async () => {
  fetchMock.mockResolvedValue(json(null, 201));
  const e = await rejection(createPage('a', new Blob(['x'])));
  expect(e.code).toBe('internal');
  expect(store).toEqual({});
});

test('waitForJob with a done job but no hat does not invent a result', async () => {
  vi.useFakeTimers();
  fetchMock.mockResolvedValue(json({ status: 'done' }));
  const p = waitForJob('j1');
  await vi.advanceTimersByTimeAsync(10);
  await expect(p).resolves.toEqual({ settled: false, gone: false });
});

test('waitForJob gives up at once when the job is gone (404)', async () => {
  vi.useFakeTimers();
  fetchMock.mockResolvedValue(json({ error: 'not_found' }, 404));
  const p = waitForJob('j1');
  await vi.advanceTimersByTimeAsync(10);
  await expect(p).resolves.toEqual({ settled: false, gone: true });
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('verifyOwner: owner for a 204, not_owner only for a 403, unknown for every other failure', async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await verifyOwner('s 1', 'tok')).toBe('owner');
  expect(fetchMock.mock.calls[0][0]).toBe('/api/pages/s%201/owner');
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { 'x-owner-token': 'tok' } });
  fetchMock.mockResolvedValueOnce(json({ error: 'forbidden' }, 403));
  expect(await verifyOwner('s1', 'wrong')).toBe('not_owner');
  fetchMock.mockResolvedValueOnce(json({ error: 'rate_limited' }, 429));
  expect(await verifyOwner('s1', 'tok')).toBe('unknown');
  fetchMock.mockResolvedValueOnce(json({ error: 'internal' }, 500));
  expect(await verifyOwner('s1', 'tok')).toBe('unknown');
  fetchMock.mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 502 }));
  expect(await verifyOwner('s1', 'tok')).toBe('unknown');
  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  expect(await verifyOwner('s1', 'tok')).toBe('unknown');
});

test('setWorn PUTs JSON with the owner token and resolves with the stored ids; errors are ApiErrors', async () => {
  fetchMock.mockResolvedValueOnce(json({ worn: ['b', 'a'] }));
  expect(await setWorn('s 1', 'tok', ['b', 'a', 'b'])).toEqual(['b', 'a']);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/pages/s%201/worn');
  expect(init).toMatchObject({ method: 'PUT', headers: { 'content-type': 'application/json', 'x-owner-token': 'tok' } });
  expect(JSON.parse(init.body)).toEqual({ worn: ['b', 'a', 'b'] });
  fetchMock.mockResolvedValueOnce(json({ error: 'bad_input' }, 400));
  expect(await rejection(setWorn('s1', 'tok', ['x']))).toMatchObject({ code: 'bad_input', status: 400 });
  fetchMock.mockResolvedValueOnce(json({ worn: 'nope' }));
  expect(await rejection(setWorn('s1', 'tok', []))).toMatchObject({ code: 'internal' });
});

test('track posts JSON, fire-and-forget, and never throws or rejects', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(track('share', 's1')).toBeUndefined();
  expect(fetchMock.mock.calls[0][0]).toBe('/api/track');
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: true });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ kind: 'share', slug: 's1' });
  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  track('save', 's1');
  fetchMock.mockResolvedValueOnce(json({ error: 'rate_limited' }, 429));
  track('card', 's1');
  fetchMock.mockImplementationOnce(() => { throw new Error('sync'); });
  expect(() => track('want', 's1')).not.toThrow();
  await new Promise((r) => setTimeout(r, 10));
  process.off('unhandledRejection', unhandled);
  expect(unhandled).not.toHaveBeenCalled();
});

test('adminLogin: 204 → true, 404 → false, anything else is an ApiError', async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await adminLogin('k')).toBe(true);
  expect(fetchMock.mock.calls[0][0]).toBe('/api/admin');
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { 'content-type': 'application/json' } });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ key: 'k' });
  fetchMock.mockResolvedValueOnce(json({ error: 'not_found' }, 404));
  expect(await adminLogin('wrong')).toBe(false);
  fetchMock.mockResolvedValueOnce(json({ error: 'forbidden' }, 403));
  expect(await rejection(adminLogin('k'))).toMatchObject({ code: 'forbidden', status: 403 });
});

test('waitForJob says whether the server settled the job or the wait gave up', async () => {
  vi.useFakeTimers();
  const failed: PublicHat = { ...kitHat, status: 'failed', rarity: 'N' };
  fetchMock.mockResolvedValueOnce(json({ status: 'failed', hat: failed }));
  const a = waitForJob('j1');
  await vi.advanceTimersByTimeAsync(10);
  await expect(a).resolves.toEqual({ hat: failed, settled: true });

  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => json({ status: 'running', hat: { ...kitHat, rarity: 'SR' } }));
  const b = waitForJob('j1', { intervalMs: 100, timeoutMs: 1000 });
  await vi.advanceTimersByTimeAsync(1200);
  await expect(b).resolves.toEqual({ settled: false, gone: false });

  fetchMock.mockReset();
  fetchMock.mockResolvedValue(json({ error: 'not_found' }, 404));
  const c = waitForJob('j1');
  await vi.advanceTimersByTimeAsync(10);
  await expect(c).resolves.toMatchObject({ settled: false });
});

test('waitForJob: when the deadline ends the wait, one last read (not cut short by it) can still settle the hat', async () => {
  vi.useFakeTimers();
  const ready: PublicHat = { ...kitHat, status: 'ready', rarity: 'SR' };
  const start = Date.now();
  // Every read before the deadline hangs (a frozen tab: the deadline aborts it); the read after it answers done.
  fetchMock.mockImplementation((_url: string, init: RequestInit) => Date.now() - start >= 1000
    ? Promise.resolve(json({ status: 'done', hat: ready }))
    : new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))));
  const a = waitForJob('j1', { intervalMs: 100, timeoutMs: 1000 });
  await vi.advanceTimersByTimeAsync(1010);
  await expect(a).resolves.toEqual({ hat: ready, settled: true });
  expect(fetchMock.mock.calls.at(-1)![1].signal.aborted).toBe(false);

  // The caller's own abort ("不织了") makes no last read.
  fetchMock.mockReset();
  hanging();
  const stop = new AbortController();
  const b = waitForJob('j1', { intervalMs: 100, timeoutMs: 5000, signal: stop.signal });
  await vi.advanceTimersByTimeAsync(10);
  const calls = fetchMock.mock.calls.length;
  stop.abort();
  await vi.advanceTimersByTimeAsync(10);
  await expect(b).resolves.toMatchObject({ settled: false });
  expect(fetchMock.mock.calls.length).toBe(calls);
});

test('getPage reads the page without caching', async () => {
  fetchMock.mockResolvedValue(json({ slug: 'a b', viewer: { gave: null, triesLeft: 3, admin: false } }));
  await expect(getPage('a b')).resolves.toMatchObject({ slug: 'a b' });
  expect(fetchMock.mock.calls[0][0]).toBe('/api/pages/a%20b');
  expect((fetchMock.mock.calls[0][1] as RequestInit).cache).toBe('no-store');
});
