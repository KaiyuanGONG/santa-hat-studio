import { describe, expect, test } from 'vitest';
import { guardMutation } from './origin';

const req = (headers: Record<string, string>, url = 'https://santa.example/api/x') => new Request(url, { method: 'POST', headers });
const status = async (r: Response | null) => (r ? { status: r.status, body: await r.json(), cache: r.headers.get('cache-control') } : null);

describe('guardMutation: cross-site refusal', () => {
  test('no Origin and no Sec-Fetch-Site (a non-browser client) passes', () => {
    expect(guardMutation(req({}), 'none')).toBeNull();
  });

  test.each(['same-origin', 'none'])('Sec-Fetch-Site %s passes', (site) => {
    expect(guardMutation(req({ 'sec-fetch-site': site }), 'none')).toBeNull();
  });

  test.each(['cross-site', 'same-site', 'anything'])('Sec-Fetch-Site %s is forbidden 403, whatever the Origin', async (site) => {
    const r = guardMutation(req({ 'sec-fetch-site': site, origin: 'https://santa.example', host: 'santa.example' }), 'none');
    expect(await status(r)).toEqual({ status: 403, body: { error: 'forbidden' }, cache: 'no-store' });
  });

  test('an Origin equal to the host passes (host header, then x-forwarded-host)', () => {
    expect(guardMutation(req({ origin: 'https://santa.example', host: 'santa.example' }), 'none')).toBeNull();
    expect(guardMutation(req({ origin: 'http://localhost:3100', host: 'localhost:3100' }), 'none')).toBeNull();
    expect(guardMutation(req({ origin: 'https://santa.example', host: 'internal:3000', 'x-forwarded-host': 'santa.example' }), 'none')).toBeNull();
    expect(guardMutation(req({ origin: 'https://Santa.Example', host: 'santa.example' }), 'none')).toBeNull();
  });

  test.each([
    ['another site', { origin: 'https://evil.example', host: 'santa.example' }],
    ['another port', { origin: 'http://localhost:3311', host: 'localhost:3100' }],
    ['a subdomain', { origin: 'https://x.santa.example', host: 'santa.example' }],
    ['an opaque origin', { origin: 'null', host: 'santa.example' }],
    ['a forwarded host that differs', { origin: 'https://santa.example', host: 'santa.example', 'x-forwarded-host': 'other.example' }],
  ])('an Origin of %s is forbidden 403', async (_n, headers) => {
    expect(await status(guardMutation(req(headers), 'none'))).toEqual({ status: 403, body: { error: 'forbidden' }, cache: 'no-store' });
  });

  test('with no host header the request URL host is used', () => {
    expect(guardMutation(req({ origin: 'https://santa.example' }), 'none')).toBeNull();
    expect(guardMutation(req({ origin: 'https://evil.example' }), 'none')).not.toBeNull();
  });
});

describe('guardMutation: content types', () => {
  test.each(['application/json', 'application/json; charset=utf-8', 'Application/JSON'])('json accepts %s', (ct) => {
    expect(guardMutation(req({ 'content-type': ct }), 'json')).toBeNull();
  });

  test.each(['text/plain', 'text/plain;charset=UTF-8', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', ''])('json refuses "%s" with bad_input 400', async (ct) => {
    expect(await status(guardMutation(req(ct ? { 'content-type': ct } : {}), 'json'))).toEqual({ status: 400, body: { error: 'bad_input' }, cache: 'no-store' });
  });

  test('multipart accepts multipart/form-data only', async () => {
    expect(guardMutation(req({ 'content-type': 'multipart/form-data; boundary=----x' }), 'multipart')).toBeNull();
    for (const ct of ['application/x-www-form-urlencoded', 'text/plain', 'application/json', '']) {
      expect(await status(guardMutation(req(ct ? { 'content-type': ct } : {}), 'multipart'))).toMatchObject({ status: 400, body: { error: 'bad_input' } });
    }
  });

  test('a cross-site request is refused as forbidden before its content type is looked at', async () => {
    expect((await status(guardMutation(req({ 'sec-fetch-site': 'cross-site', 'content-type': 'text/plain' }), 'json')))!.status).toBe(403);
  });
});
