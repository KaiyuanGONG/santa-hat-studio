import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { resetMemoryRepo } from './repo';
import { IP_ADMIN_TRIES_PER_HOUR } from '@/shared/limits';
import { adminCookie, adminEnabled, checkAdminKey, isAdmin, isAdminCookie } from './admin';
import { resetEnvForTests } from './env';

const KEY = 'operator-key-0123456789';
const withKey = (key: string | undefined) => {
  vi.stubEnv('ADMIN_KEY', key);
  resetEnvForTests();
};
beforeEach(() => {
  resetMemoryRepo();
  withKey(KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetEnvForTests();
});

const value = (setCookie: string) => setCookie.split(';')[0]!.split('=').slice(1).join('=');
const req = (cookie?: string) => new Request('http://x', { headers: cookie ? { cookie } : {} });

test('the cookie is HttpOnly, SameSite=Lax, 30 days, and Secure only in production', () => {
  const c = adminCookie();
  expect(c).toMatch(/^adm=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Lax; Path=\/; Max-Age=2592000$/);
  vi.stubEnv('NODE_ENV', 'production');
  expect(adminCookie()).toMatch(/; Secure$/);
});

test('isAdmin accepts the cookie, rejects a forged, absent or other cookie, and the key never appears in it', () => {
  const c = adminCookie();
  expect(c).not.toContain(KEY);
  expect(isAdmin(req(c.split(';')[0]!))).toBe(true);
  expect(isAdmin(req('did=x; ' + c.split(';')[0]!))).toBe(true);
  expect(isAdmin(req())).toBe(false);
  expect(isAdmin(req('adm=' + 'A'.repeat(43)))).toBe(false);
  expect(isAdmin(req('adm=' + value(c) + 'x'))).toBe(false);
  expect(isAdmin(req('adm=' + KEY))).toBe(false);
  expect(isAdmin(req('did=' + value(c)))).toBe(false);
  expect(isAdminCookie(value(c))).toBe(true);
  expect(isAdminCookie(undefined)).toBe(false);
});

test('changing the key invalidates old cookies; without a key nobody is the operator', () => {
  const old = adminCookie().split(';')[0]!;
  withKey(KEY + '-rotated');
  expect(isAdmin(req(old))).toBe(false);
  withKey(undefined);
  expect(adminEnabled()).toBe(false);
  expect(isAdmin(req(old))).toBe(false);
  expect(() => adminCookie()).toThrow();
});

test('a key under 16 characters is treated as unset, with one warning that does not show it', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  withKey('short-key-15chr');
  expect(adminEnabled()).toBe(false);
  expect(isAdmin(req('adm=anything'))).toBe(false);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(warn.mock.calls)).not.toContain('short-key-15chr');
  withKey('0123456789abcdef');
  expect(adminEnabled()).toBe(true);
});

test('an ADMIN_KEY pasted with a trailing space or newline still opens with the key as typed', async () => {
  withKey(KEY + ' \n');
  expect(adminEnabled()).toBe(true);
  expect(await checkAdminKey({ key: KEY, device: 'd', ipHash: 'ip1' })).toBe(true);
  expect(isAdmin(req('adm=' + value(adminCookie())))).toBe(true);
});

test('checkAdminKey: right key true, wrong or missing key false, and every attempt counts toward the hourly cap', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const who = { device: 'd', ipHash: 'ip1' };
  expect(await checkAdminKey({ key: KEY, ...who })).toBe(true);
  expect(await checkAdminKey({ key: KEY + 'x', ...who })).toBe(false);
  expect(await checkAdminKey({ key: undefined, ...who })).toBe(false);
  for (let i = 3; i < IP_ADMIN_TRIES_PER_HOUR; i++) await checkAdminKey({ key: 'wrong', ...who });
  // the cap is reached: even the right key is refused, alike
  expect(await checkAdminKey({ key: KEY, ...who })).toBe(false);
  expect(JSON.stringify(warn.mock.calls)).not.toContain(KEY);
  // another network is not affected
  expect(await checkAdminKey({ key: KEY, device: 'd', ipHash: 'ip2' })).toBe(true);
});
