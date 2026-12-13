import { TEXT_INPUT_MAX_CHARS } from '@/shared/limits';
import { AppError } from './errors';

/** JSON bodies of the small endpoints (gifts, report) are refused above this size. */
export const JSON_BODY_MAX_BYTES = 4096;

/**
 * A short text field (name, message, word, locale, an id) as sent: a string of at most TEXT_INPUT_MAX_CHARS
 * UTF-16 units, else bad_input. Checked before any cleaning, so no request can make cleaning expensive.
 */
export function shortText(v: unknown): string {
  if (typeof v !== 'string' || v.length > TEXT_INPUT_MAX_CHARS) throw new AppError('bad_input', 400);
  return v;
}

/** The body as a JSON object; bad_input when it is larger than JSON_BODY_MAX_BYTES, not JSON, or not an object. */
export async function readJsonObject(req: Request): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get('content-length'));
  if (declared > JSON_BODY_MAX_BYTES) throw new AppError('bad_input', 400);
  let text: string;
  try {
    text = await req.text();
  } catch {
    throw new AppError('bad_input', 400);
  }
  if (text.length > JSON_BODY_MAX_BYTES) throw new AppError('bad_input', 400);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new AppError('bad_input', 400);
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new AppError('bad_input', 400);
  return body as Record<string, unknown>;
}
