/**
 * The page runs inside WeChat's own webview (its user agent says `MicroMessenger`). Used only where that webview
 * differs in a way the page must follow: it does not download `blob:` links (the save and share sheets lead with the
 * long-press line instead), and its own "copy link / forward" menu carries the URL the page was loaded with (a manage
 * link is reloaded at its plain address once its key is stored).
 */
export function isWeChat(userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return /MicroMessenger/i.test(userAgent);
}
