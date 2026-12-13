import { randomUUID } from 'node:crypto';
import { getDevice, withDevice } from '@/server/device';
import { guardMutation } from '@/server/origin';

/**
 * Establish the signed browser cookie and an opaque correlation ID before any paid
 * work. No user input, database writes, generation or quota reservations here.
 */
export function POST(req: Request): Response {
  const refused = guardMutation(req, 'none');
  if (refused) return refused;
  const response = Response.json({ jobId: randomUUID() }, { headers: { 'Cache-Control': 'no-store' } });
  return withDevice(response, getDevice(req));
}
