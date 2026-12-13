import sharp from 'sharp';
import { expandPortrait } from '@/server/outpaint';
import { mockAI } from '@/server/ai/mock';

const samples = [
  { id: 'cat', left: 91, top: 171, side: 330 },
  { id: 'dog', left: 68, top: 187, side: 323 },
  { id: 'girl', left: 122, top: 222, side: 270 },
] as const;

// The three tight crops used for the 1.1 trial. Check the compositing math without model access.
export async function checkSamples() {
  const ai = mockAI();
  for (const { id, left, top, side } of samples) {
    const avatar = await sharp('docs/ai/av_' + id + '.png').extract({ left, top, width: side, height: side }).webp({ quality: 95 }).toBuffer();
    const png = await expandPortrait(avatar, ai, AbortSignal.timeout(15000), async () => {});
    const output = sharp(png);
    const meta = await output.metadata();
    if (meta.width !== 1024 || meta.height !== 1024 || !(await output.stats()).isOpaque) {
      throw new Error('Invalid square for ' + id);
    }
    const original = await sharp(avatar).resize(656, 656).removeAlpha().raw().toBuffer();
    const kept = await output.extract({ left: 184, top: 368, width: 656, height: 656 }).removeAlpha().raw().toBuffer();
    if (!original.equals(kept)) throw new Error('Source pixels changed for ' + id);
    console.log(id, 'mock portrait checked');
  }
}
