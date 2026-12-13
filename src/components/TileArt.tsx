import { useEffect, useRef } from 'react';
import { hatContext, drawHatArt } from './hatCanvas';
import type { Skin } from '@/shared/hats/render';
import type { PublicHat } from '@/shared/types';

const ART_W = 168, ART_H = 144, HAT_W = 104;

/** The hat itself, knitted at once and its AI picture (if any) laid over it once loaded; mounted only while near. */
export default function TileArt({ hat }: { hat: PublicHat }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = hatContext(ref.current); if (!g) return;
    const paint = (skin: Skin) => drawHatArt(g, skin, ART_W, ART_H, HAT_W);
    paint({ spec: hat.spec, img: null, meta: null, mix: 0 });
    const image = hat.image; if (!image) return;
    let off = false;
    const im = new Image(); im.decoding = 'async'; im.src = image.url;
    im.decode().then(() => { if (!off) paint({ spec: hat.spec, img: im, meta: image, mix: 1 }); }, () => { /* the knitted hat stays */ });
    return () => { off = true; im.src = ''; };
  }, [hat]);
  return <canvas ref={ref} width={ART_W} height={ART_H} />;
}
