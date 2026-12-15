import { ApiError } from './api';
import { prepareJob } from './knitApi';
import { readStore } from './browserStore';
import { FUSION_VERSION, type FusionGuide, type FusionStatus } from '@/shared/fusion';

export async function readBalance(signal: AbortSignal): Promise<FusionStatus> {
  const res = await fetch('/api/fusion', { method: 'GET', cache: 'no-store', signal });
  if (!res.ok) throw new ApiError('network', res.status);
  const state = await res.json();
  if (!Number.isInteger(state.remaining) || state.remaining < 0) throw new ApiError('internal', 500);
  return state as FusionStatus;
}

/** Only the confirmation button may send the crop, hat and approximate pose. */
export async function submitFusion({ frame, hat, guide }: { frame: Blob; hat: Blob; guide: FusionGuide }, slug?: string) {
  const headers: Record<string, string> = { 'x-confirm-fusion': FUSION_VERSION };
  const form = new FormData();
  if (slug) {
    const token = readStore('owner:' + slug);
    if (!token) throw new ApiError('notOwner', 403);
    headers['x-owner-token'] = token;
    form.set('slug', slug);
  }
  form.set('scope', slug ? 'page' : 'local');
  form.set('frame', frame, 'portrait.png');
  form.set('hat', hat, 'hat.png');
  form.set('guide', JSON.stringify(guide));
  await prepareJob(); // establish the signed cookie with no image, prompt or charge
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 65_000);
  try {
    const response = await fetch('/api/fusion', { method: 'POST', headers, body: form, signal: stop.signal, redirect: 'error' });
    if (!response.ok) {
      const code = (await response.json().catch(() => null))?.error;
      throw new ApiError(typeof code === 'string' ? code : 'internal', response.status);
    }
    const image = await response.blob();
    if (image.type !== 'image/png' || !image.size) throw new ApiError('internal', 500);
    return { image, remaining: Number(response.headers.get('x-fusion-remaining')) };
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError('network', 0);
  } finally { clearTimeout(timer); }
}
