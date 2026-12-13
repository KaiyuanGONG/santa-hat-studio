import { afterEach, expect, test, vi } from 'vitest';
import { openaiCardWriter, parseHatCopy } from './cardWriter';

const theme = { word: '论文终稿' };
const result = {
  parts: [{ zh: '批注', en: 'notes', pct: 38 }, { zh: '截图', en: 'shot', pct: 24 }, { zh: '改字', en: 'edits', pct: 38 }],
  zh: { badge: '终稿现形', line: '说是终稿，截图里还在改字。' },
  en: { badge: 'Final?', line: 'You called it final—there are still edits in the screenshot.' },
};
afterEach(() => vi.unstubAllGlobals());

test('one bounded, structured, text-only request returns both languages with equal recipe weights', async () => {
  const request = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json({
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }],
  }));
  vi.stubGlobal('fetch', request);
  const signal = new AbortController().signal;
  const copy = await openaiCardWriter('')(theme, signal);
  expect(request).toHaveBeenCalledOnce();
  const [url, init] = request.mock.calls[0]!;
  expect(url).toBe('https://api.openai.com/v1/chat/completions');
  expect(init.signal).toBe(signal);
  const body = JSON.parse(String(init.body));
  expect(body).toMatchObject({ max_completion_tokens: 900, response_format: { json_schema: { strict: true } } });
  expect(body.messages[1]).toEqual({ role: 'user', content: JSON.stringify(theme) });
  expect(copy).toEqual({
    'zh-CN': ['终稿现形', result.zh.line, '批注 38% · 截图 24% · 改字 38%'],
    en: ['Final?', result.en.line, 'notes 38% · shot 24% · edits 38%'],
  });
});

test('rejects generic copy, markup, broken translations, excessive length and bogus recipes', () => {
  for (const bad of [
    { zh: { ...result.zh, line: '戴上它，氛围感拉满！' } },
    { zh: { ...result.zh, line: '看看这个网址例子．com https://example.com' } },
    { zh: { ...result.zh, badge: '截图\u202e' } },
    { en: { ...result.en, line: 'Claim <script>' } },
    { en: { ...result.en, line: 'endless '.repeat(11) } },
    { en: result.zh },
    { parts: result.parts.slice(0, 2) },
    { parts: result.parts.map((p, i) => i ? p : { ...p, pct: 37 }) },
    { parts: result.parts.map(p => ({ ...p, zh: '改字' })) },
  ]) expect(() => parseHatCopy({ ...result, ...bad })).toThrow();
});

test.each([
  { finish_reason: 'length', message: { content: JSON.stringify(result) } },
  { finish_reason: 'stop', message: { refusal: 'refusal', content: JSON.stringify(result) } },
  { finish_reason: 'stop', message: { content: 'not JSON' } },
])('a refusal or incomplete response is not retried %#', async choice => {
  const request = vi.fn(async () => Response.json({ choices: [choice] }));
  vi.stubGlobal('fetch', request);
  await expect(openaiCardWriter('')(theme, new AbortController().signal)).rejects.toThrow();
  expect(request).toHaveBeenCalledOnce();
});
