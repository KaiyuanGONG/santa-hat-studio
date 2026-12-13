'use client';

import { useRef, useState, type PointerEvent } from 'react';
import { lineFit, type Point } from '@/shared/portrait';
import type { PortraitFit } from '@/shared/types';
import styles from './HatRail.module.css';

/** Draw straight on a private upload. This guide lives above the portrait
 * canvas so neither its dots nor the dotted line are baked into an export. */
export default function BrimTarget({ hint, fit, prompt, onPlace, onTap }: {
  hint: string; fit: PortraitFit; prompt: boolean; onTap(): void; onPlace(fit: PortraitFit): void;
}) {
  const pointer = useRef<{ id: number; start: Point } | null>(null);
  const moved = useRef(false);
  const [line, setLine] = useState<[Point, Point]>();
  const point = (e: PointerEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const clamp = (x: number) => Math.min(1, Math.max(0, x));
    return { x: clamp((e.clientX - box.left) / box.width), y: clamp((e.clientY - box.top) / box.height) };
  };
  const cancel = () => { pointer.current = null; setLine(undefined); };
  const [a, b] = line ?? [{ x: .25, y: .325 }, { x: .73, y: .265 }];
  return <button type="button" className={styles.portrait} data-placing={prompt || undefined}
    aria-label={hint} onClick={e => { if (!moved.current || e.detail === 0) onTap(); }}
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0 || pointer.current) return;
      moved.current = false;
      pointer.current = { id: e.pointerId, start: point(e) };
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e => {
      const current = pointer.current;
      if (current?.id !== e.pointerId) return;
      const end = point(e);
      if (Math.hypot(current.start.x - end.x, current.start.y - end.y) > .04) moved.current = true;
      if (moved.current) setLine([current.start, end]);
    }}
    onPointerUp={e => {
      const current = pointer.current;
      if (current?.id !== e.pointerId) return;
      const next = lineFit(fit, current.start, point(e));
      cancel();
      if (next) { moved.current = true; onPlace(next); }
    }}
    onPointerCancel={cancel} onLostPointerCapture={cancel}>
    {(prompt || line) && <svg viewBox="0 0 100 100" className={styles.brim} data-idle={!line || undefined} aria-hidden="true">
      <g strokeLinecap="round">
        <line x1={a.x*100} y1={a.y*100} x2={b.x*100} y2={b.y*100} stroke="#2b271f" strokeWidth="2" />
        <line x1={a.x*100} y1={a.y*100} x2={b.x*100} y2={b.y*100} stroke="#ffdc6b" strokeWidth="1.25" strokeDasharray="2 2.4" />
        {[a,b].map((p,i) => <circle key={i} cx={p.x*100} cy={p.y*100} r="2.4" fill="#ffdc6b" stroke="#573427" strokeWidth=".8" />)}
      </g>
    </svg>}
  </button>;
}
