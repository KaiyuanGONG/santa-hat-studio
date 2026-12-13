/** A picture as a data: URL (what an <img> must show for a long press to save it in WeChat; blob: URLs do not work there). */
export function dataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => (typeof r.result === 'string' ? resolve(r.result) : reject(new Error('read')));
    r.onerror = () => reject(r.error ?? new Error('read'));
    r.readAsDataURL(b);
  });
}
