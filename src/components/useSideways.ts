'use client';

import { useSyncExternalStore } from 'react';

/**
 * The same query as the .rotate layer in globals.css: a phone held sideways. The min-width keeps a portrait phone with
 * its keyboard up (the viewport shrinks to wider than tall in Android webviews) from counting as sideways.
 */
export const SIDEWAYS_QUERY = '(orientation: landscape) and (max-height: 479px) and (min-width: 500px)';

function subscribe(cb: () => void): () => void {
  const mq = window.matchMedia?.(SIDEWAYS_QUERY);
  if (!mq) return () => {};
  if (typeof mq.addEventListener === 'function') { mq.addEventListener('change', cb); return () => mq.removeEventListener('change', cb); }
  mq.addListener(cb); return () => mq.removeListener(cb);   // older in-app browsers
}
const snapshot = () => !!window.matchMedia?.(SIDEWAYS_QUERY).matches;

/** True while the rotate layer covers the page: the stage is paused under it (the server says false). */
export function useSideways(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
