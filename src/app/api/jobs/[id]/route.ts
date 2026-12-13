import { getDevice, withDevice } from '@/server/device';
import { toResponse } from '@/server/errors';
import { readJob } from '@/server/jobs';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const device = getDevice(req);
  let res: Response;
  try {
    const { id } = await ctx.params;
    res = Response.json(await readJob(id, device.id), { status: 200 });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
