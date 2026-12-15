// The invitation and the link are separate fields for native sharing, one message for copy and paste.
export type SendResult = 'shared' | 'copied' | 'cancelled' | 'failed';

export const linkText = (url: string, text?: string) => text ? text + '\n' + url : url;

/** `url` should be the plain page URL (plainPageUrl). A cancelled share sheet is 'cancelled', never a copy or a failure. */
export async function sendLink(url: string, title: string, text?: string): Promise<SendResult> {
  if (typeof navigator.share === 'function') {
    try { await navigator.share(text ? { title, url, text } : { title, url }); return 'shared'; } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      /* the share sheet failed: fall back to a copy */
    }
  }
  return (await copyLink(url, text)) ? 'copied' : 'failed';
}

/** A missing invitation deliberately copies only the URL. */
export async function copyLink(url: string, text?: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(linkText(url, text)); return true; } catch { return false; }
}
