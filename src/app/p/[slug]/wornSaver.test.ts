import { createWornSaver } from './wornSaver';

/** A send that answers when the test says so. */
function server() {
  const calls: { worn: string[]; ok(v?: string[]): void; no(e: unknown): void }[] = [];
  const send = (worn: string[]) => new Promise<string[]>((res, rej) => calls.push({ worn, ok: v => res(v ?? worn), no: rej }));
  return { calls, send };
}
const tick = () => new Promise(r => setTimeout(r, 0));

test('a refused save rolls back to what the server holds and says why', async () => {
  const s = server(), saved: string[][] = [], failed: [string[], unknown][] = [];
  const w = createWornSaver({ initial: ['a', 'b'], send: s.send, onSaved: x => saved.push(x), onFailed: (x, e) => failed.push([x, e]) });
  w.choose(['a']);
  s.calls[0]!.no('network');
  await tick();
  expect(failed).toEqual([[['a', 'b'], 'network']]);
  expect(saved).toEqual([]);
  expect(w.held()).toEqual(['a', 'b']);
});

test('quick choices: one request at a time, only the newest is sent next, then the page is reconciled once', async () => {
  const s = server(), saved: string[][] = [];
  const w = createWornSaver({ initial: [], send: s.send, onSaved: x => saved.push(x), onFailed: () => { throw new Error('no'); } });
  w.choose(['a']); w.choose(['a', 'b']); w.choose(['a', 'b', 'c']);
  expect(s.calls.map(c => c.worn)).toEqual([['a']]);
  s.calls[0]!.ok(); await tick();
  expect(s.calls.map(c => c.worn)).toEqual([['a'], ['a', 'b', 'c']]);
  expect(saved).toEqual([]);                                   // a newer choice is still on its way: nothing reconciled yet
  s.calls[1]!.ok(['a', 'c']); await tick();                     // the server's answer wins
  expect(saved).toEqual([['a', 'c']]);
  expect(w.held()).toEqual(['a', 'c']);
});

test('a later failure rolls back to the last list the server confirmed', async () => {
  const s = server(), failed: string[][] = [];
  const w = createWornSaver({ initial: ['x'], send: s.send, onSaved: () => {}, onFailed: x => failed.push(x) });
  w.choose(['a']); w.choose(['b']);
  s.calls[0]!.ok(); await tick();
  s.calls[1]!.no('forbidden'); await tick();
  expect(failed).toEqual([['a']]);
});

test('a gift taken off the page while its save is in flight: no error, the choice is sent again without it', async () => {
  const s = server(), saved: string[][] = [], failed: unknown[] = [];
  const w = createWornSaver({ initial: ['a', 'b'], send: s.send, onSaved: x => saved.push(x), onFailed: (_x, e) => failed.push(e) });
  w.choose(['a', 'b', 'c']);
  w.forget('c');
  s.calls[0]!.no('bad_input'); await tick();
  expect(failed).toEqual([]);
  expect(s.calls[1]!.worn).toEqual(['a', 'b']);
  s.calls[1]!.ok(); await tick();
  expect(saved).toEqual([['a', 'b']]);
});

test('a fresh page read updates what is held only while nothing is being saved', async () => {
  const s = server();
  const w = createWornSaver({ initial: ['a'], send: s.send, onSaved: () => {}, onFailed: () => {} });
  w.sync(['b']); expect(w.held()).toEqual(['b']);
  w.choose(['c']); w.sync(['d']); expect(w.held()).toEqual(['b']);
});

test('pending: true from a choice until every save has answered (a refresh then keeps the newer choice on screen)', async () => {
  const s = server();
  const w = createWornSaver({ initial: [], send: s.send, onSaved: () => {}, onFailed: () => {} });
  expect(w.pending()).toBe(false);
  w.choose(['a']); w.choose(['a', 'b']);
  expect(w.pending()).toBe(true);
  s.calls[0]!.ok(); await tick();
  expect(w.pending()).toBe(true);                       // the newest choice is on its way now
  s.calls[1]!.ok(); await tick();
  expect(w.pending()).toBe(false);
  w.choose(['b']); s.calls[2]!.no('network'); await tick();
  expect(w.pending()).toBe(false);                      // a refused save is over too
});
