import { qrMatrix } from './qr';

const URL_TYPICAL = 'https://santa-hat.vercel.app/p/abcdefghjk';

/** The 7×7 finder pattern: a dark ring, a light ring, a dark 3×3 core. */
function finderAt(m: boolean[][], r0: number, c0: number): boolean {
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
    const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
    if (m[r0 + r]![c0 + c] !== (ring !== 2)) return false;
  }
  return true;
}

test('a typical page URL gives a square matrix of 25–41 modules', () => {
  const m = qrMatrix(URL_TYPICAL);
  expect(m.length).toBeGreaterThanOrEqual(25);
  expect(m.length).toBeLessThanOrEqual(41);
  for (const row of m) expect(row).toHaveLength(m.length);
  // a longer production-like origin still fits
  expect(qrMatrix('https://santa-hat-git-plan-2-rarity-someone.vercel.app/p/abcdefghjk').length).toBeLessThanOrEqual(41);
});

test('the three finder patterns sit in the corners', () => {
  const m = qrMatrix(URL_TYPICAL), n = m.length;
  expect(finderAt(m, 0, 0)).toBe(true);
  expect(finderAt(m, 0, n - 7)).toBe(true);
  expect(finderAt(m, n - 7, 0)).toBe(true);
  expect(finderAt(m, n - 7, n - 7)).toBe(false);   // no finder in the fourth corner
  expect(m[0]![0]).toBe(true);
  expect(m[0]![n - 1]).toBe(true);
  expect(m[n - 1]![0]).toBe(true);
});

test('deterministic: the same text gives the same matrix, another text another one', () => {
  expect(qrMatrix(URL_TYPICAL)).toEqual(qrMatrix(URL_TYPICAL));
  expect(qrMatrix(URL_TYPICAL)).not.toEqual(qrMatrix('https://santa-hat.vercel.app/p/bcdefghjkm'));
});

test('error correction M: a short text is version 1 (21 modules) at level M', () => {
  // 14 bytes fit version 1 at M (capacity 14) but not at Q (11) or H (7): the size shows the level is no higher than M,
  // and 15 bytes (over M's capacity, under L's 17) going to version 2 shows it is not L.
  expect(qrMatrix('abcdefghijklmn').length).toBe(21);
  expect(qrMatrix('abcdefghijklmno').length).toBe(25);
});
