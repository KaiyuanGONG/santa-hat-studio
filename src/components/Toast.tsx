'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Show = (text: string) => void;
const ToastContext = createContext<Show>(() => {});

const SHOW_MS = 2600;

/** One toast at a time; a new one replaces the current one. Read out politely by screen readers. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [text, setText] = useState('');
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback<Show>(text => {
    if (timer.current) clearTimeout(timer.current);
    setText(text);
    setOn(true);
    timer.current = setTimeout(() => setOn(false), SHOW_MS + Math.min(2000, text.length * 40));
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className={'toast' + (on ? ' on' : '')} role="status" aria-live="polite">{text}</div>
    </ToastContext.Provider>
  );
}

/** `toast(text)` shows a short message from anywhere under ToastProvider. */
export const useToast = (): Show => useContext(ToastContext);
