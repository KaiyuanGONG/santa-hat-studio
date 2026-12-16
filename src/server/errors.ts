import { errorKind } from './ai/types';

export type ErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'cookies_required'
  | 'fusion_busy'
  | 'fusion_failed'
  | 'fusion_unavailable'
  | 'bad_input'
  | 'bad_image'
  | 'blocked'
  | 'tries_exhausted'
  | 'rate_limited'
  | 'page_full'
  | 'already_gave'
  | 'moderation_unavailable';

export class AppError extends Error {
  constructor(
    public code: ErrorCode,
    public status: number,
  ) {
    super(code);
    this.name = 'AppError';
  }
}

/** Known errors map to their code and status; anything else is logged and answered as an opaque 500. */
export function toResponse(e: unknown): Response {
  if (e instanceof AppError) return Response.json({ error: e.code }, { status: e.status });
  console.error('request failed', { error: errorKind(e) });
  return Response.json({ error: 'internal' }, { status: 500 });
}
