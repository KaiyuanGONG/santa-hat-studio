import { env } from '@/server/env';

export const dynamic = 'force-dynamic';

/** `{ ok: true }` and nothing about the stack. Reading the config first makes a misconfigured server answer 500. */
export function GET() {
  void env.repo;
  return Response.json({ ok: true });
}
