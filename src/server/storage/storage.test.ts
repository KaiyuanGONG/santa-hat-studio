import { makeMemoryStorage } from './memory';
import type { StoredObject } from './types';

test('memory storage: put, get, delete; deleting a missing key is not an error', async () => {
  const s = makeMemoryStorage(new Map<string, StoredObject>());
  await s.put('tmp/a.png', new Uint8Array([1, 2]), 'image/png');
  expect(await s.get('tmp/a.png')).toEqual({ bytes: new Uint8Array([1, 2]), contentType: 'image/png' });
  await s.delete('tmp/a.png');
  expect(await s.get('tmp/a.png')).toBeNull();
  await expect(s.delete('tmp/a.png')).resolves.toBeUndefined();
});
