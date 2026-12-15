import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import sharp from 'sharp';
import { PRESETS } from '@/shared/hats/kit';
import { hatFromWord } from '@/shared/hats/fromWord';
import { customDesign } from '@/shared/hats/custom';
import { openaiAnalyzer, openaiHatMaker, openaiModerator, openaiOutpainter } from './openai';
import { withBlocklist, BLOCKLIST } from './blocklist';
import { editPrompt, wordPrompt } from './prompts';
import { ProviderError } from './types';

const png = new Uint8Array([137, 80, 78, 71]);
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('openai seam', () => {
  test('analysis request and parsing', async () => {
    fetchMock.mockResolvedValueOnce(json({ choices: [{ message: { content: JSON.stringify({ subject: 'animal', hasHead: true, eyeLineY: 0.55, headLeftX: 0.23, headRightX: 0.78, tiltDeg: 0, traits: 'tan dog', flagged: false, flagReason: '' }) } }] }));
    const a = await openaiAnalyzer('k').analyze(png);
    const [url, init] = fetchMock.mock.calls[0]; const body = JSON.parse(init.body);
    expect(url).toBe('https://api.openai.com/v1/chat/completions'); expect(init.headers.Authorization).toBe('Bearer k');
    expect(body.model).toBe('gpt-5.4-mini'); expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.messages[1].content[0].image_url.detail).toBe('low'); expect(a).toMatchObject({ v: 1, subject: 'animal', eyeLineY: 0.55 });
  });
  test('analysis clamps out-of-range numbers and rejects malformed output', async () => {
    fetchMock.mockResolvedValueOnce(json({ choices: [{ message: { content: JSON.stringify({ subject: 'person', hasHead: true, eyeLineY: 1.4, headLeftX: -0.2, headRightX: 0.9, tiltDeg: 200, traits: 't'.repeat(300), flagged: false, flagReason: '' }) } }] }));
    const a = await openaiAnalyzer('k').analyze(png);
    expect(a).toMatchObject({ eyeLineY: 1, headLeftX: 0, headRightX: 0.9, tiltDeg: 90 });
    expect(a.traits.length).toBe(200);
    fetchMock.mockResolvedValueOnce(json({ choices: [{ message: { content: 'not json' } }] }));
    await expect(openaiAnalyzer('k').analyze(png)).rejects.toThrow();
    fetchMock.mockResolvedValueOnce(json({ choices: [{ message: { content: JSON.stringify({ subject: 'nope' }) } }] }));
    await expect(openaiAnalyzer('k').analyze(png)).rejects.toThrow();
  });
  test('avatar hat goes to images/edits with the template first', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ b64_json: Buffer.from('PNG').toString('base64') }] }));
    const out = await openaiHatMaker('k').fromAvatar(png, new AbortController().signal);
    expect(Buffer.from(out).toString()).toBe('PNG');
    const [url, init] = fetchMock.mock.calls[0]; const form = init.body as FormData;
    expect(url).toBe('https://api.openai.com/v1/images/edits');
    expect(form.get('model')).toBe('gpt-image-2.6-flare'); expect(form.get('quality')).toBe('low'); expect(form.get('size')).toBe('1024x1024');
    expect(form.get('background')).toBe('transparent'); expect(form.get('output_format')).toBe('png'); expect(form.getAll('image[]').length).toBe(2); expect(form.get('prompt')).toBe(editPrompt());
    const names = form.getAll('image[]').map((f) => (f as File).name);
    expect(names).toEqual(['template.png', 'avatar.png']);
  });
  test.each([
    ['pointy', 'Santa hat'], ['beanie', 'Round beanie'], ['fisherman', 'fisherman cap'],
    ['beret', 'French beret'], ['earflap', 'Earflap cap'], ['tall', 'Tall knitted cap'],
  ] as const)('both image routes respect the chosen %s design in a single request each', async (shape, label) => {
    const design = { ...PRESETS.love, shape, name: 'private label', from: 'private note', body: '#164b37', brim: '#e9c069' };
    const signal = new AbortController().signal;
    const maker = openaiHatMaker('k');
    fetchMock.mockImplementation(() => Promise.resolve(json({ data: [{ b64_json: 'AA==' }] })));
    await maker.fromAvatar(png, signal, design);
    await maker.fromWord('红果', signal, design);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const form = fetchMock.mock.calls[0][1].body as FormData;
    const [reference, photo] = form.getAll('image[]') as File[];
    expect(reference.name).toBe('template.png');
    const metadata = await sharp(Buffer.from(await reference.arrayBuffer())).metadata();
    expect(metadata).toMatchObject({ format: 'png', width: 1024, height: 1024, hasAlpha: true });
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(png);
    const photoPrompt = String(form.get('prompt'));
    const wordPrompt = JSON.parse(fetchMock.mock.calls[1][1].body).prompt;
    for (const prompt of [photoPrompt, wordPrompt]) {
      expect(prompt).toContain(label);
      expect(prompt).toContain('#164b37, #e9c069');
      expect(prompt).toContain('small hearts');
      expect(prompt).not.toMatch(/private|white knitted beanie|exactly the same/i);
    }
    expect(photoPrompt).toContain('Image 2');
    expect(wordPrompt).toContain('"红果"');
  });
  test('a missing template keeps the selected silhouette and a plain knit without referring to a second image', () => {
    const prompt = editPrompt({ ...PRESETS.classic, shape: 'fisherman', body: 'private text' }, false);
    expect(prompt).toContain('fisherman cap');
    expect(prompt).toContain('Plain solid-colour');
    expect(prompt).not.toMatch(/image [12]|private text|matching colour/i);
  });
  test('a chosen yarn overrides the inspiration palette for words and photos, Auto remains flexible', () => {
    const knit = { ...hatFromWord('cinnamon'), shape: 'beret' as const, pattern: 'dots' as const, body: '#146152', fixedYarn: true };
    for (const prompt of [editPrompt(knit), wordPrompt('strawberry milk', knit)]) {
      expect(prompt).toContain('#146152 as the dominant crown yarn');
      expect(prompt).not.toMatch(/Rebalance|colour pairing/);
    }
    expect(editPrompt({ ...knit, fixedYarn: false })).toContain('Rebalance');
  });

  test('the original Santa preset keeps its white trim', () => {
    const prompt = wordPrompt('圣诞', hatFromWord('圣诞'));
    expect(prompt).toContain('white fluffy cuff');
    expect(prompt).not.toContain('monochrome');
  });

  test.each([
    ['橘猫开会', 'ginger tabbies'], ['Berries', 'wild strawberries'], ['今天不上班', 'white cat curled up asleep'],
    ['嘴硬心软', 'blush heart'], ['Up late', 'black cat'], ['显眼包', 'shooting star'],
  ])('the %s suggestion carries its embroidery into a different silhouette', (word, motif) => {
    const knit = customDesign(hatFromWord(word), { shape: 'beret' });
    const prompt = wordPrompt(word, knit);
    expect(prompt).toContain('French beret');
    expect(prompt).toContain(motif);
    expect(prompt).toContain(knit.body + ', ' + knit.brim + ', ' + knit.accent);
    expect(prompt).not.toMatch(/monochrome|Rebalance|unadorned/);
    expect(prompt).toContain(JSON.stringify(word));
  });
  test('a solid white short cap sends only the body colour, including for the folded cuff', async () => {
    const design = { ...hatFromWord('纯色白短帽'), brim: '#aa3355', accent: '#990011' };
    expect(design).toMatchObject({ shape: 'fisherman', pattern: 'plain' });
    const maker = openaiHatMaker('k'), signal = new AbortController().signal;
    fetchMock.mockImplementation(() => Promise.resolve(json({ data: [{ b64_json: 'AA==' }] })));
    await maker.fromWord('纯色白短帽', signal, design);
    await maker.fromAvatar(png, signal, design);
    const word = JSON.parse(fetchMock.mock.calls[0][1].body).prompt;
    const photo = fetchMock.mock.calls[1][1].body.get('prompt');
    for (const prompt of [word, photo]) {
      expect(prompt.match(/#[\da-f]{6}/gi)).toEqual([design.body]);
      expect(prompt).toContain('exactly one yarn colour');
      expect(prompt).toContain('turned-up cuff');
      expect(prompt).not.toMatch(/colour pairing|Rebalance|coloured knit motifs/);
    }
  });
  test('portrait expansion edits a single image with a separate mask and no hat template', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ b64_json: 'AA==' }] }));
    const signal = new AbortController().signal;
    await openaiOutpainter('k')(png, new Uint8Array([0, 1]), signal);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/images/edits');
    expect(init.signal).toBe(signal);
    const form = init.body as FormData;
    expect(form.get('model')).toBe('gpt-image-2.6-flare');
    expect(form.get('quality')).toBe('low');
    expect(form.get('size')).toBe('1024x1024');
    expect(form.get('output_format')).toBe('png');
    expect(form.get('background')).toBe('opaque');
    expect(form.getAll('image[]')).toHaveLength(0);
    expect((form.get('image') as File).name).toBe('portrait.png');
    expect((form.get('mask') as File).name).toBe('mask.png');
  });
  test('word hat goes to images/generations with the word quoted', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ b64_json: 'AA==' }] }));
    await openaiHatMaker('k').fromWord('暴富', new AbortController().signal);
    const [url, init] = fetchMock.mock.calls[0]; expect(url).toBe('https://api.openai.com/v1/images/generations'); expect(JSON.parse(init.body).prompt).toContain('"暴富"');
  });
  test('a blocklisted word is refused without a network call', async () => {
    const m = withBlocklist(openaiModerator('k')); expect(await m.check({ text: 'x ' + BLOCKLIST[0] + ' y' })).toEqual({ ok: false, reason: 'blocklist' }); expect(fetchMock).not.toHaveBeenCalled();
  });
  test('http error from the image model throws, without the key', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    const err = await openaiHatMaker('secret-key').fromWord('x', new AbortController().signal).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error); expect((err as Error).message).toContain('500'); expect((err as Error).message).not.toContain('secret-key');
  });
  test('an http error carries its status (ProviderError); a 200 without an image is a plain Error', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"error":"bad"}', { status: 400 }));
    const refused = await openaiHatMaker('k').fromAvatar(png, new AbortController().signal).catch((e: Error) => e);
    expect(refused).toBeInstanceOf(ProviderError); expect(refused).toMatchObject({ status: 400 });
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429 }));
    expect(await openaiHatMaker('k').fromWord('x', new AbortController().signal).catch((e: Error) => e)).toMatchObject({ status: 429 });
    fetchMock.mockResolvedValueOnce(json({ data: [] }));
    const opaque = await openaiHatMaker('k').fromWord('x', new AbortController().signal).catch((e: Error) => e);
    expect(opaque).toBeInstanceOf(Error); expect(opaque).not.toBeInstanceOf(ProviderError);
  });
  test('moderation: flagged → not ok; two failures → moderation_unavailable', async () => {
    fetchMock.mockResolvedValueOnce(json({ results: [{ flagged: true }] })); expect((await openaiModerator('k').check({ text: 'x' })).ok).toBe(false);
    fetchMock.mockRejectedValueOnce(new Error('net')).mockRejectedValueOnce(new Error('net'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(openaiModerator('k').check({ text: 'secret words' })).rejects.toMatchObject({ code: 'moderation_unavailable', status: 503 });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith('moderation unavailable', { error: 'Error' });
    warn.mockRestore();
  });
  test('moderation retries once and an empty check makes no call', async () => {
    fetchMock.mockRejectedValueOnce(new Error('net')).mockResolvedValueOnce(json({ results: [{ flagged: false }] }));
    expect(await openaiModerator('k').check({ text: 'x', png })).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockClear();
    expect(await openaiModerator('k').check({})).toEqual({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([
    [], [{}], [null], [{ flagged: 'false' }], [{ flagged: false }, { flagged: 0 }],
  ].map(results => ({ results })))('moderation rejects malformed results %# after one retry', async ({ results }) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchMock.mockImplementation(() => Promise.resolve(json({ results })));
    await expect(openaiModerator('k').check({ png })).rejects.toMatchObject({ code: 'moderation_unavailable', status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  test('an expired outer deadline prevents network calls, including a retry through the blocklist', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const signal = AbortSignal.abort();
    await expect(withBlocklist(openaiModerator('k')).check({ png }, signal)).rejects.toMatchObject({ code: 'moderation_unavailable' });
    await expect(openaiAnalyzer('k').analyze(png, signal)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  test.each([400, 200])('image errors never echo raw response data, including malformed success (%i)', async status => {
    fetchMock.mockResolvedValueOnce(new Response('private response contents', { status }));
    await expect(openaiHatMaker('k').fromWord('snow', new AbortController().signal)).rejects.not.toThrow(/private response/);
  });
  test('blocklist matches through spacing and case, and passes images through', async () => {
    const inner = { check: vi.fn().mockResolvedValue({ ok: true }) };
    const m = withBlocklist(inner);
    expect(await m.check({ text: BLOCKLIST[0].toUpperCase().split('').join(' ') })).toEqual({ ok: false, reason: 'blocklist' });
    expect(await m.check({ png })).toEqual({ ok: true });
    expect(inner.check).toHaveBeenCalledTimes(1);
  });
});
