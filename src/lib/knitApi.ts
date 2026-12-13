// The knitting and editing jobs load only on a user action. A visitor who
// just tries a ready-made hat needs neither an upload nor a polling loop.
import { ApiError, request, UPLOAD_TIMEOUT_MS } from './api';
import { JOB_WAIT_MS } from '@/shared/limits';
import type { CustomDesign } from '@/shared/hats/custom';
import type { Rarity } from '@/shared/rarity';
import type { MakeHatResult, PublicGift, PublicHat } from '@/shared/types';

export type HatSourceInput = { type: 'avatar'; file: Blob } | { type: 'word'; word: string } | { type: 'preset'; id: string };

export async function prepareJob(): Promise<string> {
  const { jobId } = await request<{ jobId: string }>('/api/hats/prepare', { method: 'POST' });
  if (typeof jobId !== 'string' || !jobId) throw new ApiError('internal', 500);
  return jobId;
}

/** `rarity`: the operator forces the tier of an AI hat (the server ignores it for anyone else, and for ready-made hats). */
export function makeHat(slug: string, source: HatSourceInput, rarity?: Rarity, jobId?: string, personal?: CustomDesign): Promise<MakeHatResult> {
  const form = new FormData();
  if (personal) {
    form.set('personal', '1');
    if (personal.shape) form.set('shape', personal.shape);
    if (personal.yarn) form.set('yarn', personal.yarn);
  } else form.set('slug', slug);
  form.set('type', source.type);
  if (source.type === 'avatar') form.set('avatar', source.file, 'avatar.jpg');
  else if (source.type === 'word') form.set('word', source.word);
  else form.set('preset', source.id);
  if (jobId) form.set('jobId', jobId);
  if (rarity) form.set('rarity', rarity);
  return request<MakeHatResult>('/api/hats', { method: 'POST', body: form }, { timeoutMs: UPLOAD_TIMEOUT_MS });
}

type JobState = { status: 'queued' | 'running' | 'done' | 'failed'; hat: PublicHat };

export type JobEnd = { hat: PublicHat; settled: true } | { settled: false; gone: boolean };

/** A timeout is resumable. Only a terminal response from the server may produce a sendable hat. */
export async function waitForJob(id: string, o: { intervalMs?: number; timeoutMs?: number; signal?: AbortSignal; pendingUntil?: number } = {}): Promise<JobEnd> {
  const intervalMs = o.intervalMs ?? 1500, timeoutMs = o.timeoutMs ?? JOB_WAIT_MS;
  const stop = new AbortController();
  let deadline = false, gone = false;
  const timer = setTimeout(() => { deadline = true; stop.abort(); }, timeoutMs);
  const onAbort = () => stop.abort();
  if (o.signal?.aborted) stop.abort(); else o.signal?.addEventListener('abort', onAbort);
  const gaveUp = (): JobEnd => ({ settled: false, gone });
  const read = async (signal: AbortSignal | undefined): Promise<JobEnd | null> => {
    const job = await request<Partial<JobState>>('/api/jobs/' + encodeURIComponent(id), { signal });
    if (job.status === 'done' || job.status === 'failed') return job.hat ? { hat: job.hat, settled: true } : gaveUp();
    return null;
  };
  try {
    while (!stop.signal.aborted) {
      try {
        const end = await read(stop.signal);
        if (end) return end;
      } catch (e) {
        // A reloaded tab may be ahead of the original upload. Give that request time to create its row.
        if (e instanceof ApiError && e.status === 404 && Date.now() >= (o.pendingUntil ?? 0)) { gone = true; break; }
        /* anything else: keep trying until the deadline */
      }
      await sleep(intervalMs, stop.signal);
    }
    if (deadline && !gone && !o.signal?.aborted) {
      try { const end = await read(o.signal); if (end) return end; } catch (e) { gone = e instanceof ApiError && e.status === 404; }
    }
    return gaveUp();
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener('abort', onAbort);
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal.aborted) return resolve();
    const done = () => { clearTimeout(t); signal.removeEventListener('abort', done); resolve(); };
    const t = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

export async function expandPage(slug: string, token: string): Promise<Blob> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 75_000);
  try {
    const response = await fetch('/api/pages/' + encodeURIComponent(slug) + '/expand', {
      method: 'POST', headers: { 'x-owner-token': token }, signal: controller.signal,
    });
    if (!response.ok) throw new ApiError((await response.json()).error ?? 'unavailable', response.status);
    const image = await response.blob();
    if (image.type !== 'image/png') throw new ApiError('bad_image', 422);
    return image;
  } finally { clearTimeout(timer); }
}

export function personalHats() {
  return request<{ hats: PublicHat[]; triesLeft: number }>('/api/hats/personal', { cache: 'no-store' });
}

export async function publishPersonal(slug: string, token: string, hatId: string): Promise<PublicGift> {
  const { gift } = await request<{ gift: PublicGift }>('/api/pages/' + encodeURIComponent(slug) + '/personal', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-owner-token': token },
    body: JSON.stringify({ hatId }),
  });
  return gift;
}
