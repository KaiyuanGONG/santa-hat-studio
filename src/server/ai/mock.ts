import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { hex2rgb, hsl2hex } from '@/shared/color';
import { FUSION_HAT_INSET, FUSION_HAT_SIZE, type FusionGuide } from '@/shared/fusion';
import { patColor } from '@/shared/hats/kit';
import type { HatShape } from '@/shared/types';
import { env } from '../env';
import { knitTemplate } from '../images';
import type { AI, HatDesign, HatMaker } from './types';

/** The yarn colour for a source: a hue from the source's hash, so the same word or picture always gets the same hat. */
export function mockHue(source: Uint8Array | string): number {
  return createHash('sha256').update(source).digest().readUInt16BE(0) % 360;
}

// Band position, midtone of the crown and midtone of the band in each neutral reference.
// Compensating for the original yarn keeps a dark sample's trim from washing out when dyed.
const swatches: Record<HatShape, [number, number, number]> = {
  pointy: [0.65, 146, 215], beanie: [0.69, 123, 184], fisherman: [0.54, 199, 199],
  beret: [0.70, 145, 130], earflap: [0.52, 172, 147], tall: [0.68, 220, 220],
};

/**
 * A deterministic offline swatch. Dye the local silhouette, retaining its alpha and yarn shading.
 * The small patterned band uses the same stitch colours as the procedural fallback.
 */
export async function mockHatPng(source: Uint8Array | string, design?: HatDesign): Promise<Uint8Array> {
  const shape = design?.shape ?? 'tall';
  const template = await knitTemplate(shape);
  if (!template) throw new Error('Mock hat template unavailable');
  const { data: out, info: { width, height } } = await sharp(template).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const hue = mockHue(source);
  const body = hex2rgb(design?.body ?? hsl2hex(hue, 62, 55));
  const brim = design?.pattern === 'plain' && shape !== 'pointy' ? body : hex2rgb(design?.brim ?? hsl2hex(hue, 62, 44));
  const [start, crownTone, bandTone] = swatches[shape];
  const band = Math.round(height * start);
  const spec = design && { ...design, id: 'mock', name: '', from: '', seed: hue };
  const stitches = spec && spec.pattern !== 'plain' ? Array.from({ length: 10 }, (_, row) =>
    Array.from({ length: 32 }, (_, col) => hex2rgb(patColor(spec, col - 16, row)))) : null;
  for (let y = 0; y < height; y++) {
    const row = stitches?.[Math.floor((band - y - 1) / 25)];
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
      if (!out[i + 3]) continue;
      // The Santa pompom hangs beside the patterned cone. Keep the two yarns separate.
      const trim = y >= band || (shape === 'pointy' && x > width * 0.68 && out[i] > 170);
      const colour = trim ? brim : row?.[Math.floor(x * 32 / width)] ?? body;
      const shade = Math.max(0.25, 1 + (out[i] - (trim ? bandTone : crownTone)) / 112);
      for (let channel = 0; channel < 3; channel++) out[i + channel] = Math.min(255, Math.round(colour[channel] * shade));
    }
  }
  return new Uint8Array(await sharp(out, { raw: { width, height, channels: 4 } }).png().toBuffer());
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new Error('aborted'));
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t);
      reject(new Error('aborted'));
    };
    const t = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function make(source: Uint8Array | string, signal: AbortSignal, design?: HatDesign): Promise<Uint8Array> {
  await wait(env.mockDelayMs, signal);
  if (env.mockFail) throw new Error('mock hat maker failed');
  return mockHatPng(source, design);
}

const maker: HatMaker = { name: 'mock', fromAvatar: make, fromWord: (word, signal, design) => make('word:' + word, signal, design) };

// Approximate the brim for offline previews. The square viewport clips even
// a large or tilted hat without cropping the underlying face.
function mockOverlay(hat: Uint8Array, guide: FusionGuide): Buffer {
  const { x, y, w, tilt } = guide;
  const size = w * 1024 * FUSION_HAT_SIZE / (FUSION_HAT_SIZE - 2 * FUSION_HAT_INSET);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1024" height="1024">
    <image transform="translate(${x * 1024} ${y * 1024}) rotate(${tilt * 180 / Math.PI})"
      x="${-size / 2}" y="${-size * .87}" width="${size}" height="${size}"
      xlink:href="data:image/png;base64,${Buffer.from(hat).toString('base64')}"/>
  </svg>`);
}

export function mockAI(): AI {
  return {
    analyzer: {
      async analyze(png) {
        // Flat test swatches stand in for the demo cat. Give actual photos a neutral
        // description so their palette and content seed can select any silhouette.
        const tones = png.length ? await sharp(png).resize(8, 8).removeAlpha().greyscale().raw().toBuffer().catch(() => null) : null;
        const traits = tones && Math.max(...tones) - Math.min(...tones) > 8 ? 'varied tones' : 'orange cartoon cat';
        return { v: 1, subject: 'cartoon', hasHead: true, eyeLineY: 0.58, headLeftX: 0.22, headRightX: 0.78, tiltDeg: 0, traits, flagged: false, flagReason: '' };
      },
    },
    makers: [maker],
    async fuse(frame, signal, reference) {
      await wait(env.mockDelayMs, signal);
      if (env.mockFail) throw new Error('mock fusion failed');
      // Deliberately local and recognizable in tests. No network and no source retention.
      const picture = sharp(frame).flatten({ background: '#e5cda9' }).modulate({ saturation: 0.86 });
      if (reference) picture.composite([{ input: mockOverlay(reference.hat, reference.guide) }]);
      return picture.png().toBuffer();
    },
    async outpaint(canvas, _mask, signal) {
      await wait(env.mockDelayMs, signal);
      if (env.mockFail) throw new Error('mock outpaint failed');
      // Offline stand-in only. A blurred edge extension makes framing and compositing testable without a model.
      const { data, info } = await sharp(canvas).trim().png().toBuffer({ resolveWithObject: true });
      const left = Math.abs(info.trimOffsetLeft ?? 0), top = Math.abs(info.trimOffsetTop ?? 0);
      const extended = await sharp(data).extend({ left, right: left, top, bottom: 0, extendWith: 'copy' }).png().toBuffer();
      return sharp(extended).blur(24).png().toBuffer();
    },
    moderator: {
      async check({ text }) {
        return text?.includes('BLOCKME') ? { ok: false, reason: 'blocked' } : { ok: true };
      },
    },
  };
}
