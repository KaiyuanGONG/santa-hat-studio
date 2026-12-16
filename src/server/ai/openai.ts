import { z } from 'zod';
import { AI_CHECK_TIMEOUT_MS } from '@/shared/limits';
import type { Analysis } from '@/shared/types';
import { AppError } from '../errors';
import { fusionPrompt } from './fusionPrompt';
import { knitTemplate } from '../images';
import { ANALYSIS_SCHEMA, ANALYSIS_SYSTEM, editPrompt, OUTPAINT_PROMPT, wordPrompt } from './prompts';
import { errorKind, FusionBlocked, ProviderError, type Analyzer, type FusionReference, type HatMaker, type Moderator, type Outpainter } from './types';

const BASE = 'https://api.openai.com/v1';
const IMAGE_MODEL = 'gpt-image-2.6-flare';
const IMAGE_PARAMS = { quality: 'low', size: '1024x1024', background: 'transparent', output_format: 'png' } as const;

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
// Copy into a fresh ArrayBuffer so the Blob never views a shared or resizable buffer.
const pngBlob = (bytes: Uint8Array) => new Blob([new Uint8Array(bytes)], { type: 'image/png' });

async function failure(what: string, res: Response): Promise<ProviderError> {
  await res.body?.cancel().catch(() => {});
  return new ProviderError(`${what} failed: ${res.status}`, res.status);
}

function checkSignal(outer?: AbortSignal): AbortSignal {
  outer?.throwIfAborted();
  const timeout = AbortSignal.timeout(AI_CHECK_TIMEOUT_MS);
  return outer ? AbortSignal.any([outer, timeout]) : timeout;
}

const moderationShape = z.object({ results: z.array(z.object({ flagged: z.boolean() })).min(1) });

const analysisShape = z.object({
  subject: z.enum(['person', 'animal', 'cartoon', 'object', 'scenery', 'text', 'other']),
  hasHead: z.boolean(),
  eyeLineY: z.number(),
  headLeftX: z.number(),
  headRightX: z.number(),
  tiltDeg: z.number(),
  traits: z.string(),
  flagged: z.boolean(),
  flagReason: z.string(),
});

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function openaiAnalyzer(key: string): Analyzer {
  return {
    async analyze(png512, signal) {
      const res = await fetch(`${BASE}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-5.4-mini',
          messages: [
            { role: 'system', content: ANALYSIS_SYSTEM },
            { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${b64(png512)}`, detail: 'low' } }] },
          ],
          response_format: { type: 'json_schema', json_schema: { name: 'avatar_analysis', strict: true, schema: ANALYSIS_SCHEMA } },
        }),
        signal: checkSignal(signal),
      });
      if (!res.ok) throw await failure('analysis', res);
      const data = (await res.json()) as { choices?: { message?: { content?: string | null; refusal?: string | null } }[] };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error('analysis returned no content (refusal or empty)');
      const a = analysisShape.parse(JSON.parse(content));
      const out: Analysis = {
        v: 1,
        ...a,
        eyeLineY: clamp(a.eyeLineY, 0, 1),
        headLeftX: clamp(a.headLeftX, 0, 1),
        headRightX: clamp(a.headRightX, 0, 1),
        tiltDeg: clamp(a.tiltDeg, -90, 90),
        traits: a.traits.slice(0, 200),
      };
      return out;
    },
  };
}

async function imageBytes(what: string, res: Response): Promise<Uint8Array> {
  if (!res.ok) throw await failure(what, res);
  const data = await res.json().catch(() => null);
  const b = data?.data?.[0]?.b64_json;
  if (!b || typeof b !== 'string') throw new Error(`${what} returned no image`);
  return new Uint8Array(Buffer.from(b, 'base64'));
}

export function openaiHatMaker(key: string): HatMaker {
  return {
    name: `openai:${IMAGE_MODEL}`,
    async fromAvatar(png512, signal, design) {
      signal.throwIfAborted();
      const template = await knitTemplate(design?.shape);
      signal.throwIfAborted();
      const form = new FormData();
      form.set('model', IMAGE_MODEL);
      for (const [k, v] of Object.entries(IMAGE_PARAMS)) form.set(k, v);
      form.set('prompt', editPrompt(design, !!template));
      if (template) form.append('image[]', pngBlob(template), 'template.png');
      form.append('image[]', pngBlob(png512), 'avatar.png');
      const res = await fetch(`${BASE}/images/edits`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal });
      return imageBytes('image edit', res);
    },
    async fromWord(word, signal, design) {
      const res = await fetch(`${BASE}/images/generations`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: IMAGE_MODEL, ...IMAGE_PARAMS, prompt: wordPrompt(word, design) }),
        signal,
      });
      return imageBytes('image generation', res);
    },
  };
}

export function openaiOutpainter(key: string): Outpainter {
  return async (canvas, mask, signal) => {
    const form = new FormData();
    form.set('model', IMAGE_MODEL);
    form.set('quality', IMAGE_PARAMS.quality);
    form.set('size', IMAGE_PARAMS.size);
    form.set('output_format', 'png');
    form.set('background', 'opaque');
    form.set('prompt', OUTPAINT_PROMPT);
    form.set('image', pngBlob(canvas), 'portrait.png');
    form.set('mask', pngBlob(mask), 'mask.png');
    const res = await fetch(`${BASE}/images/edits`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal });
    return imageBytes('portrait edit', res);
  };
}

export function openaiModerator(key: string): Moderator {
  async function once(input: ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[], signal?: AbortSignal) {
    const res = await fetch(`${BASE}/moderations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'omni-moderation-latest', input }),
      signal: checkSignal(signal),
    });
    if (!res.ok) throw await failure('moderation', res);
    const data = moderationShape.parse(await res.json());
    return data.results.some((r) => r.flagged);
  }
  return {
    async check({ text, png }, signal) {
      const input: Parameters<typeof once>[0] = [];
      if (text) input.push({ type: 'text', text });
      if (png) input.push({ type: 'image_url', image_url: { url: `data:image/png;base64,${b64(png)}` } });
      if (input.length === 0) return { ok: true };
      for (let attempt = 0; ; attempt++) {
        try {
          const flagged = await once(input, signal);
          return flagged ? { ok: false, reason: 'flagged' } : { ok: true };
        } catch (e) {
          if (attempt >= 1 || signal?.aborted) {
            console.warn('moderation unavailable', { error: errorKind(e) });
            throw new AppError('moderation_unavailable', 503);
          }
        }
      }
    },
  };
}

/** One private edit. Leave the image API's default safety filtering enabled. */
export async function fuseWithOpenAI(key: string, frame: Uint8Array, signal: AbortSignal, reference?: FusionReference) {
  const form = new FormData();
  form.set('model', IMAGE_MODEL);
  form.set('size', IMAGE_PARAMS.size);
  form.set('quality', IMAGE_PARAMS.quality);
  form.set('background', 'opaque');
  form.set('output_format', 'png');
  form.set('prompt', fusionPrompt(reference?.guide));
  form.append('image[]', pngBlob(frame), 'portrait.png');
  if (reference) form.append('image[]', pngBlob(reference.hat), 'hat.png');
  const res = await fetch(`${BASE}/images/edits`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal, redirect: 'error',
  });
  if ([400, 403, 422].includes(res.status)) {
    // Error messages can contain input text. Only read machine-readable codes.
    const error = (await res.json().catch(() => null))?.error;
    if (error?.code === 'moderation_blocked' || error?.code === 'content_policy_violation') {
      const details = error.moderation_details;
      throw new FusionBlocked(res.status, details?.moderation_stage, details?.categories);
    }
    throw new ProviderError('Portrait edit rejected', res.status);
  }
  return imageBytes('portrait blend', res);
}
