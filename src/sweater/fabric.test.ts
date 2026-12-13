import { labelBox } from '@/lib/stageLayout';
import { designCells, fabricGrid } from './fabric';
import { createFabric } from './fabric';
import type { Palette } from '@/shared/types';

const base = { cols: 44, rows: 113, n0: 8, n1: 23, d0: 80, nameMask: () => false };
test('borders, name, reindeer nose, tree star', () => {
  const c = designCells({ ...base, nameMask: (col, r) => col === 10 && r === 12 }), at = (col: number, r: number) => c[r * 44 + col];
  expect(at(0, 6)).toBe(3); expect(at(2, 6)).toBe(5);            // zig-zag row n0 - 2
  expect(at(10, 12)).toBe(3);                                    // knitted name
  expect(at(0, 84)).toBe(5);                                     // Rudolph's nose: DEER row 4, column 0
  expect(at(17, 83)).toBe(4);                                    // star on the tree: TREE row 0 at d0 + 3, column 14 + 3
  expect([0, 1]).toContain(at(20, 50));                          // plain field: this grid cell holds no snowflake
});
test('no band when d0 is -1; same input -> same cells', () => {
  const a = designCells({ ...base, d0: -1 }), b = designCells({ ...base, d0: -1 });
  expect(a).toEqual(b); expect(Array.from(a.slice(80 * 44, 91 * 44)).every(v => v !== 5 && v !== 4)).toBe(true);
});
test('the home paper clears the hanging hats, including on short desktop screens', () => {
  for (const [w, h] of [[320, 568], [390, 720], [520, 670], [1280, 720], [1280, 800], [390, 844]]) {
    const grid = fabricGrid(w, h, true);
    const label = labelBox(w, h, true);
    expect(label.top).toBe(Math.round((grid.n1 + 3) * grid.sh + 2));
    const topPin = 0.515 * h - Math.min(w * 0.54, h * 0.26, 270) / 2 - 0.14 * Math.min(w * 0.195, h * 0.095, 98);
    expect(label.top + (h <= 640 ? 35 : 62)).toBeLessThan(topPin);
  }
});

test('grid follows the screen', () => { const g = fabricGrid(390, 844); expect(g.cols).toBeGreaterThanOrEqual(45); expect(g.n1).toBe(23); expect(fabricGrid(360, 640).n1).toBe(19); expect(fabricGrid(1280, 800).sw).toBe(11); });

test('setKnitted paints only rows that are not yet painted', () => {
  let strokes = 0;
  const ctx = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : () => { if (k === 'stroke') strokes++; }), set: (t, k: string, v) => { t[k] = v; return true; } });
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = { createElement: () => ({ getContext: () => ctx }) };
  g.Path2D = class { moveTo() {} lineTo() {} };
  const grid = fabricGrid(390, 844), total = grid.rows;
  const pal = { bg: '#336655', bgLift: '#447766', cream: '#ffeecc', accent: '#ffcc33', xmas: '#cc2222' } as Palette;
  const f = createFabric({ width: 390, height: 844, palette: pal, cells: new Uint8Array(grid.cols * grid.rows), grid });
  f.setKnitted(total);
  const first = strokes;
  expect(first).toBeGreaterThan(0);
  f.setKnitted(total / 2); f.setKnitted(10); f.setKnitted(total);
  expect(strokes).toBe(first);
  expect(f.knitted).toBe(total);
  f.clear(); f.setKnitted(5);
  expect(strokes).toBeGreaterThan(first);
  delete g.document; delete g.Path2D;
});

describe('the name band', () => {
  const band = (c: Uint8Array) => Array.from(c.slice(base.n0 * base.cols, base.n1 * base.cols));
  test('a name the fabric cannot knit (mask all false) gets a knitted MERRY XMAS: the band rows hold cream cells', () => {
    const c = designCells({ ...base, nameMask: () => false, band: 'xmas' });
    expect(band(c).filter(v => v === 3).length).toBeGreaterThan(60);
    // two lines of 5×7 letters, centred: the M of MERRY starts the top line (its left post is cream from the first row)
    const w = 5 * 5 + 4, off = Math.floor((base.cols - w) / 2);
    expect(c[base.n0 * base.cols + off]).toBe(3);
    expect(c[base.n0 * base.cols + off + 2]).not.toBe(3);      // the gap at the top of the M
  });
  test('a knittable name: the band rows hold the mask only', () => {
    const only = (col: number, r: number) => col === 10 && r === 12;
    for (const opts of [{}, { band: 'name' as const }]) {
      const c = designCells({ ...base, nameMask: only, ...opts });
      const cream = band(c).flatMap((v, i) => (v === 3 ? [i] : []));
      expect(cream).toEqual([(12 - base.n0) * base.cols + 10]);
    }
  });
  test('a short band (11 rows) on a phone still knits a word, never outside the band', () => {
    const short = { ...base, n1: base.n0 + 11 };
    const c = designCells({ ...short, band: 'xmas' });
    expect(Array.from(c.slice(short.n0 * 44, short.n1 * 44)).filter(v => v === 3).length).toBeGreaterThan(30);
    expect(Array.from(c.slice(short.n1 * 44, (short.n1 + 1) * 44)).every(v => v !== 3)).toBe(true);
  });
});
