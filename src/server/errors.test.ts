import { afterEach, expect, test, vi } from 'vitest';
import { AppError, toResponse } from './errors';

afterEach(() => vi.restoreAllMocks());

test('AppError maps to its code and status', async () => {
  const res = toResponse(new AppError('rate_limited', 429));
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ error: 'rate_limited' });
});
test('unknown errors are opaque 500s and logged once', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = toResponse(new Error('secret db detail'));
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: 'internal' });
  expect(log).toHaveBeenCalledTimes(1);
});
