import { expect, test } from 'vitest';
import { compositionKey } from './fusionCache';

test('reuse a blend only for the same portrait, hat and guide', async () => {
  const avatar = new Blob(['a']), hat = new Blob(['bc']);
  const pose = { x: .5, y: .4, w: .6, tilt: -.1 };
  const id = await compositionKey(avatar, hat, pose);
  expect(id).toMatch(/^natural-v2-[a-f0-9]{64}$/);
  expect(await compositionKey(avatar, hat, { tilt: -.1, w: .6, y: .4, x: .5 })).toBe(id);
  expect(await compositionKey(new Blob(['ab']), new Blob(['c']), pose)).not.toBe(id);
  expect(await compositionKey(avatar, new Blob(['bd']), pose)).not.toBe(id);
  expect(await compositionKey(new Blob(['z']), hat, pose)).not.toBe(id);
  for (const key of Object.keys(pose)) {
    expect(await compositionKey(avatar, hat, { ...pose, [key]: .2 })).not.toBe(id);
  }
});
