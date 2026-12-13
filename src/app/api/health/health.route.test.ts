import { expect, test } from 'vitest';
import { GET } from './route';

test('health answers { ok: true } and nothing about the stack', async () => {
  expect(await GET().json()).toEqual({ ok: true });
});
