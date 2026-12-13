import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { getDevice, withDevice } from './device';
import { env } from './env';

const req = (headers: Record<string, string> = {}) => new Request('http://x', { headers });

describe('getDevice', () => {
  afterEach(() => vi.unstubAllEnvs());

  test('a new visitor gets a cookie that is accepted next time', () => {
    const a = getDevice(req());
    expect(a.setCookie).toMatch(/^did=.+; .*HttpOnly/);
    const b = getDevice(req({ cookie: a.setCookie!.split(';')[0] }));
    expect(b.id).toBe(a.id);
    expect(b.setCookie).toBeNull();
  });

  test('a forged cookie is replaced', () => {
    const d = getDevice(req({ cookie: 'did=11111111-1111-4111-8111-111111111111.AAAA' }));
    expect(d.id).not.toBe('11111111-1111-4111-8111-111111111111');
    expect(d.setCookie).not.toBeNull();
  });

  test('a wrong-length or non-uuid cookie is replaced, never throws', () => {
    expect(getDevice(req({ cookie: 'did=garbage' })).setCookie).not.toBeNull();
    expect(getDevice(req({ cookie: 'did=.' })).setCookie).not.toBeNull();
    expect(getDevice(req({ cookie: 'did=abc.def' })).setCookie).not.toBeNull();
  });

  test('the cookie is found next to other cookies, quoted or URL-encoded', () => {
    const a = getDevice(req());
    const value = a.setCookie!.split(';')[0].slice('did='.length);
    for (const v of [value, `"${value}"`, encodeURIComponent(value)]) {
      const b = getDevice(req({ cookie: `a=1; did=${v}; theme=dark` }));
      expect(b.id).toBe(a.id);
      expect(b.setCookie).toBeNull();
    }
  });

  test('cookie attributes; Secure only in production', () => {
    const dev = getDevice(req()).setCookie!;
    expect(dev).toContain('HttpOnly');
    expect(dev).toContain('SameSite=Lax');
    expect(dev).toContain('Path=/');
    expect(dev).toContain('Max-Age=31536000');
    expect(dev).not.toContain('Secure');
    vi.stubEnv('NODE_ENV', 'production');
    expect(getDevice(req()).setCookie).toContain('Secure');
  });

  test('ipHash is a stable 16-hex hash of the first forwarded address', () => {
    const a = getDevice(req({ 'x-forwarded-for': ' 1.2.3.4 , 5.6.7.8' }));
    const b = getDevice(req({ 'x-forwarded-for': '1.2.3.4' }));
    const c = getDevice(req({ 'x-forwarded-for': '9.9.9.9' }));
    const local = getDevice(req());
    expect(a.ipHash).toMatch(/^[0-9a-f]{16}$/);
    expect(a.ipHash).toBe(b.ipHash);
    expect(c.ipHash).not.toBe(a.ipHash);
    expect(local.ipHash).toMatch(/^[0-9a-f]{16}$/);
    expect(local.ipHash).not.toBe('local');
  });

  test('the cookie signature and the IP hash are separate HMAC domains', () => {
    const mac = (s: string, enc: 'hex' | 'base64url') => createHmac('sha256', env.deviceSecret).update(s).digest(enc);
    const d = getDevice(req({ 'x-forwarded-for': '1.2.3.4' }));
    const [id, sig] = d.setCookie!.split(';')[0]!.slice('did='.length).split('.');
    expect(sig).toBe(mac('did:' + id, 'base64url'));
    expect(sig).not.toBe(mac(id!, 'base64url'));
    expect(d.ipHash).toBe(mac('ip:1.2.3.4', 'hex').slice(0, 16));
    expect(d.ipHash).not.toBe(mac('1.2.3.4', 'hex').slice(0, 16));
    // a cookie signed the old way (no domain prefix) is not accepted
    const old = `did=${id}.${mac(id!, 'base64url')}`;
    expect(getDevice(req({ cookie: old })).setCookie).not.toBeNull();
  });
});

describe('withDevice', () => {
  test('appends Set-Cookie, keeping other headers and cookies', async () => {
    const res = new Response('hi', { status: 201, headers: { 'x-a': '1' } });
    res.headers.append('set-cookie', 'other=1; Path=/');
    const out = withDevice(res, { setCookie: 'did=abc; Path=/' });
    expect(out.status).toBe(201);
    expect(await out.text()).toBe('hi');
    expect(out.headers.get('x-a')).toBe('1');
    expect(out.headers.getSetCookie()).toEqual(['other=1; Path=/', 'did=abc; Path=/']);
  });

  test('works on immutable headers (Response.redirect)', () => {
    const out = withDevice(Response.redirect('http://x/y', 302), { setCookie: 'did=abc' });
    expect(out.status).toBe(302);
    expect(out.headers.getSetCookie()).toEqual(['did=abc']);
  });

  test('returns the response unchanged without a cookie', () => {
    const res = new Response('hi');
    expect(withDevice(res, { setCookie: null })).toBe(res);
  });
});

describe('reading the device without minting one', () => {
  test('a valid cookie gives its id; absent, forged or malformed gives null', async () => {
    const { readDeviceId, deviceIdFromCookie, DEVICE_COOKIE } = await import('./device');
    const a = getDevice(req());
    const value = a.setCookie!.split(';')[0]!.slice(DEVICE_COOKIE.length + 1);
    expect(readDeviceId(req({ cookie: `${DEVICE_COOKIE}=${value}` }))).toBe(a.id);
    expect(deviceIdFromCookie(value)).toBe(a.id);
    expect(readDeviceId(req())).toBeNull();
    expect(readDeviceId(req({ cookie: 'did=11111111-1111-4111-8111-111111111111.AAAA' }))).toBeNull();
    expect(readDeviceId(req({ cookie: 'did=garbage' }))).toBeNull();
    expect(deviceIdFromCookie(undefined)).toBeNull();
    expect(deviceIdFromCookie('x.y')).toBeNull();
  });
});
