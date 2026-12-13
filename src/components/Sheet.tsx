'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

const dialogs: HTMLElement[] = [];
const topDialog = () => dialogs.at(-1);
const focusable = 'button, a[href], input, select, textarea, summary, [tabindex]';

/**
 * The top dialog owns keyboard focus. A share sheet can sit on top of a receipt, and a hat card
 * over the gallery. Keep the lower dialog mounted, but pause all interaction until it is uncovered.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, open: boolean): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const lower = topDialog();
    dialogs.push(el);
    if (lower) lower.inert = true;
    // Focus the container first to avoid bringing up a phone's keyboard.
    const enter = () => el.focus({ preventScroll: true });
    enter();
    const contain = (event: FocusEvent) => {
      if (topDialog() === el && !el.contains(event.target as Node)) enter();
    };
    const cycle = (event: KeyboardEvent) => {
      if (topDialog() !== el || event.key !== 'Tab' || event.defaultPrevented) return;
      // Re-read on each Tab. Actions can appear or become disabled while a sheet is open.
      const items = Array.from(el.querySelectorAll<HTMLElement>(focusable)).filter(node =>
        node.tabIndex >= 0 && !node.matches(':disabled') && !node.closest('[inert]') && node.getClientRects().length > 0);
      const active = document.activeElement;
      const next = event.shiftKey ? items.at(-1) : items[0];
      if (!next || !el.contains(active) || active === el || active === (event.shiftKey ? items[0] : items.at(-1))) {
        event.preventDefault();
        if (next) next.focus(); else enter();
      }
    };
    document.addEventListener('keydown', cycle);
    document.addEventListener('focusin', contain);
    return () => {
      document.removeEventListener('keydown', cycle);
      document.removeEventListener('focusin', contain);
      const wasTop = topDialog() === el;
      dialogs.splice(dialogs.indexOf(el), 1);
      if (!wasTop) return;
      const exposed = topDialog();
      if (exposed) exposed.inert = false;
      const target = before?.isConnected && (!exposed || exposed.contains(before)) ? before : exposed;
      target?.focus({ preventScroll: true });
      if (exposed && !exposed.contains(document.activeElement)) exposed.focus({ preventScroll: true });
    };
  }, [ref, open]);
}

/** How far the on-screen keyboard (or anything else) covers the bottom of the layout viewport, in px. */
function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return;
    const update = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    update();
    vv.addEventListener('resize', update); vv.addEventListener('scroll', update);
    return () => { vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update); setInset(0); };
  }, [active]);
  return inset;
}

export interface SheetProps {
  open: boolean;
  onClose(): void;
  title: ReactNode;
  children: ReactNode;
  className?: string;
  /**
   * While open, a transparent backdrop under the sheet keeps taps off the page behind it; a tap on it calls this
   * (absent: the tap does nothing).
   */
  onBackdrop?(): void;
  /** Shows a small round close button labelled with this text. */
  closeLabel?: string;
}

/**
 * A bottom sheet that is a modal dialog: slides up while `open`, focus moves in and back out, Escape closes it.
 * While closed it stays mounted (for the slide-out) but is inert and hidden from screen readers.
 * It rides above the on-screen keyboard (visualViewport), so the layout under it does not move.
 */
export default function Sheet({ open, onClose, title, children, className, onBackdrop, closeLabel }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [shown, setShown] = useState(false);
  const inset = useKeyboardInset(open);

  // Two frames, so a sheet that mounts already open still slides in from below.
  useEffect(() => {
    let b = 0;
    const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setShown(open)); });
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); };
  }, [open]);

  useDialogFocus(ref, open);

  return (
    <>
    {open && <div className="backdrop" aria-hidden="true" onClick={() => onBackdrop?.()} />}
    <div
      ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-hidden={!open} inert={!open} tabIndex={-1}
      className={'sheet' + (shown && open ? ' open' : '') + (className ? ' ' + className : '')}
      style={inset ? { bottom: inset, maxHeight: `calc(100% - ${inset + 12}px)` } : undefined}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
    >
      {closeLabel && <button type="button" className="sheet-x" aria-label={closeLabel} onClick={onClose}>×</button>}
      <h2 id={titleId}>{title}</h2>
      {children}
    </div>
    </>
  );
}
