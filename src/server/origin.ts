import { AppError, toResponse } from './errors';

/** What a mutating route reads from its body: a JSON object, a multipart form, or nothing. */
export type BodyKind = 'json' | 'multipart' | 'none';

const firstValue = (v: string | null): string => (v ?? '').split(',')[0]!.trim().toLowerCase();

/** The request's own host: `x-forwarded-host` when the platform sets it, else `host`, else the URL's. */
function ownHost(req: Request): string {
  return firstValue(req.headers.get('x-forwarded-host')) || firstValue(req.headers.get('host')) || new URL(req.url).host.toLowerCase();
}

function originHost(origin: string): string | null {
  try {
    return new URL(origin).host.toLowerCase() || null;
  } catch {
    return null;   // "null" (an opaque origin) and anything unparsable
  }
}

function check(req: Request, body: BodyKind): void {
  // Another website must not be able to make a visitor's browser act here (no CORS preflight protects simple
  // requests: forms and no-cors fetches). Browsers send Sec-Fetch-Site and Origin; clients that send neither pass.
  const site = req.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin' && site !== 'none') throw new AppError('forbidden', 403);
  const origin = req.headers.get('origin');
  if (origin !== null && originHost(origin) !== ownHost(req)) throw new AppError('forbidden', 403);

  // Only content types a cross-site form cannot send without a preflight are read.
  const type = (req.headers.get('content-type') ?? '').toLowerCase();
  if (body === 'json' && !type.startsWith('application/json')) throw new AppError('bad_input', 400);
  if (body === 'multipart' && !type.startsWith('multipart/form-data')) throw new AppError('bad_input', 400);
}

/**
 * Called first by every mutating route handler (POST and DELETE), before anything else: null when the request may
 * proceed, else the refusal (`forbidden` 403 for a cross-site request, `bad_input` 400 for a wrong content type).
 */
export function guardMutation(req: Request, body: BodyKind): Response | null {
  try {
    check(req, body);
    return null;
  } catch (e) {
    const res = toResponse(e);
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
}
