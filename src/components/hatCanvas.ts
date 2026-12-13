import { drawSkin, type Skin } from '@/shared/hats/render';

/** Art is optional in restrictive webviews. A failed canvas must leave the named controls usable. */
export function hatContext(canvas: HTMLCanvasElement | null): CanvasRenderingContext2D | null {
  try { return canvas?.getContext('2d') ?? null; }
  catch { return null; }
}

/** Centre the whole silhouette on tiles and cards. Only a portrait pins to the actual cuff. */
export function drawHatArt(g: CanvasRenderingContext2D, skin: Skin, width: number, height: number, cuff: number) {
  g.clearRect(0, 0, width, height);
  const m = skin.meta;
  if (!m) {
    const { shape } = skin.spec;
    const rise = shape === 'earflap' ? .37 : shape === 'beret' ? .27 : shape === 'fisherman' ? .28 : .5;
    drawSkin(g, skin, width / 2 + (shape === 'beret' ? .12 * cuff : 0), height / 2 + cuff * rise, cuff);
    return;
  }
  const k = Math.min(cuff / m.bw, (width - 10) / m.w, (height - 10) / m.h);
  drawSkin(g, skin, width / 2 + (m.ax - m.w / 2) * k, height / 2 + (m.ay - m.h / 2) * k, m.bw * k);
}
