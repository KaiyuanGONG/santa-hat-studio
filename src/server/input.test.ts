import { TEXT_INPUT_MAX_CHARS } from '@/shared/limits';
import { JSON_BODY_MAX_BYTES, readJsonObject, shortText } from './input';

const post = (body: string, headers: Record<string, string> = {}) => new Request('http://x', { method: 'POST', body, headers });

test('shortText accepts strings up to TEXT_INPUT_MAX_CHARS raw characters, else bad_input', () => {
  expect(shortText('a'.repeat(TEXT_INPUT_MAX_CHARS))).toHaveLength(TEXT_INPUT_MAX_CHARS);
  expect(shortText('')).toBe('');
  for (const bad of ['a'.repeat(TEXT_INPUT_MAX_CHARS + 1), 'e' + '\u{0301}'.repeat(TEXT_INPUT_MAX_CHARS), 5, null, undefined, {}]) {
    expect(() => shortText(bad)).toThrow(expect.objectContaining({ code: 'bad_input', status: 400 }));
  }
});

test('readJsonObject reads a small JSON object', async () => {
  expect(await readJsonObject(post('{"a":1}'))).toEqual({ a: 1 });
});

test('readJsonObject: not JSON, not an object, or too large → bad_input', async () => {
  for (const body of ['nope', 'null', '[]', '"x"', '3']) {
    await expect(readJsonObject(post(body))).rejects.toMatchObject({ code: 'bad_input', status: 400 });
  }
  const big = JSON.stringify({ a: 'x'.repeat(JSON_BODY_MAX_BYTES) });
  await expect(readJsonObject(post(big))).rejects.toMatchObject({ code: 'bad_input' });
  // a declared length over the limit is refused before the body is read
  const declared = new Request('http://x', { method: 'POST', body: '{}', headers: { 'content-length': String(JSON_BODY_MAX_BYTES + 1) } });
  await expect(readJsonObject(declared)).rejects.toMatchObject({ code: 'bad_input' });
});
