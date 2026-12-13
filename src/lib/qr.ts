// The QR code of a share card, as a grid of modules. Pure (works in Node and the browser).
import qrcode from 'qrcode-generator';

/** The modules of `text` encoded at error correction level M, smallest version that fits: true = dark. Row-major. */
export function qrMatrix(text: string): boolean[][] {
  const q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}
