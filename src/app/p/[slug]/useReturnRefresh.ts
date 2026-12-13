import { useEffect, useRef } from 'react';

/** Coming back to the tab re-reads the page (new hats from friends) at most this often. */
const RETURN_REFRESH_MS = 10_000;

export function useReturnRefresh(available: () => boolean, refresh: () => void): void {
  const scheduled = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A return under a modal or during a save must be replayed once the owner can see the sweater.
  const due = useRef(false), lastReturn = useRef(0);
  const onReturn = useRef(() => {});
  useEffect(() => {
    onReturn.current = () => {
      if (document.visibilityState !== 'visible') return;
      due.current = true;
      if (!available()) return;
      const now = Date.now();
      const wait = RETURN_REFRESH_MS - (now - lastReturn.current);
      if (wait > 0) {
        if (scheduled.current === null) scheduled.current = setTimeout(() => {
          scheduled.current = null;
          if (due.current) onReturn.current();
        }, wait);
        return;
      }
      due.current = false;
      lastReturn.current = now;
      refresh();
    };
    if (due.current) onReturn.current();
  });
  useEffect(() => {
    const on = () => onReturn.current();
    document.addEventListener('visibilitychange', on);
    const restored = (event: PageTransitionEvent) => { if (event.persisted) on(); };
    window.addEventListener('pageshow', restored);
    return () => {
      document.removeEventListener('visibilitychange', on);
      window.removeEventListener('pageshow', restored);
      if (scheduled.current !== null) clearTimeout(scheduled.current);
      scheduled.current = null;
    };
  }, []);
}
