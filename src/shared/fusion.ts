/** No production allowance is inferred by the client. */
export type FusionStatus = {
  enabled: boolean;
  remaining: number;
  bonus: number;
  earned: boolean;
};

export const FUSION_VERSION = 'portrait-v1';
export const FUSION_MAX_BYTES = 4_300_000;
export const FUSION_HAT_SIZE = 512;
export const FUSION_HAT_INSET = 16;
export type FusionGuide = { x: number; y: number; w: number; tilt: number };

// Only the brim gesture can influence the fixed server prompt. Reject rather
// than coerce bad numbers, extra fields or prose.
export function parseFusionGuide(raw: unknown): FusionGuide | null {
  if (typeof raw !== 'string' || raw.length > 240) return null;
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || Object.keys(obj).length !== 4) return null;
    const { x, y, w, tilt } = obj;
    if (![x, y, w, tilt].every(Number.isFinite) || x < 0 || x > 1 || y < 0 || y > 1 ||
        w < 0.15 || w > 1.55 || tilt < -1.3 || tilt > 1.3) return null;
    return { x, y, w, tilt };
  } catch { return null; }
}
