// Sending the plain page link out: the system share sheet where the browser has one, else the clipboard.
export type SendResult = 'shared' | 'copied' | 'cancelled' | 'failed';

/** `url` should be the plain page URL (plainPageUrl). A cancelled share sheet is 'cancelled', never a copy or a failure. */
export async function sendLink(url: string, title: string): Promise<SendResult> {
  if (typeof navigator.share === 'function') {
    try { await navigator.share({ title, url }); return 'shared'; } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      /* the share sheet failed: fall back to a copy */
    }
  }
  return (await copyLink(url)) ? 'copied' : 'failed';
}

/** Copies `url`; false when the clipboard is not available or refused. */
export async function copyLink(url: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(url); return true; } catch { return false; }
}
