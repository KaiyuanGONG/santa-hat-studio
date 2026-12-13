/** Shared by the canvas and its HTML label so their stitch rows always line up. */
export function stitchLayout(w: number, h: number, home = false) {
  const n0 = 8, n1 = n0 + (h < 720 ? 11 : 15);
  // Home has a hanger at the top corner of the portrait (centre .515h, half-height
  // at most .13h). Reserve the title paper, its tilt and the brass pin above it.
  const available = h * 0.385 - (h <= 640 ? 64 : 88);
  const cap = home ? Math.min(11, available / ((n1 + 3) * 0.845)) : 11;
  const sw = Math.max(8.6, Math.min(cap, w / 44));
  return { sw, sh: sw * 0.845, n0, n1 };
}

/** Place the paper label three stitch rows under the knitted name. */
export function labelBox(w: number, h: number, home = false): { top: number; bottom: number } {
  const { sh, n1 } = stitchLayout(w, h, home);
  const top = Math.round((n1 + 3) * sh + 2);
  return { top, bottom: top + 54 };
}
