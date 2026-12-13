import { timedFetch } from './timedFetch';

afterEach(() => { vi.unstubAllGlobals(); });

/** A fetch that never answers, but rejects when its signal aborts. */
function hangingFetch() {
  return vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  }));
}

// AbortSignal.timeout runs on Node's own timer, not on Vitest's fake clock: a short real limit instead.
test('aborts a request that takes longer than the limit', async () => {
  vi.stubGlobal('fetch', hangingFetch());
  const started = performance.now();
  const caught = timedFetch(40)('http://x').catch((e: unknown) => e);
  await new Promise((r) => setTimeout(r, 15));
  expect(await Promise.race([caught, Promise.resolve('pending')])).toBe('pending');
  expect(await caught).toMatchObject({ name: 'TimeoutError' });
  expect(performance.now() - started).toBeGreaterThanOrEqual(35);
});

test('keeps the caller\'s own signal and passes everything else through', async () => {
  const f = hangingFetch();
  vi.stubGlobal('fetch', f);
  const own = new AbortController();
  const p = timedFetch(8_000)('http://x', { method: 'POST', signal: own.signal });
  own.abort(new Error('caller gave up'));
  await expect(p).rejects.toThrow('caller gave up');
  expect(f.mock.calls[0]![1]).toMatchObject({ method: 'POST' });
});
