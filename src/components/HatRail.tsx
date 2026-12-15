'use client';

import { useRef, useState, type PointerEvent } from 'react';
import { useT } from './I18n';
import BrimTarget from './BrimTarget';
import type { PortraitFit } from '@/shared/types';
import TileArt from './TileArt';
import { hatTitle } from '@/lib/labels';
import { isStarter, sampleTier, type Hanger } from '@/shared/display';
import styles from './HatRail.module.css';

interface Props {
  items: Hanger[];
  onChoose(item: Hanger): void;
  onPortrait?(): void;
  portraitLabel?: string;
  canWear?: boolean;
  home?: boolean;
  bare?: boolean;
  worn?: Hanger['gift'];
  brim?: { fit: PortraitFit; prompt: boolean; onPlace(f: PortraitFit): void };
}

export default function HatRail({ items, onChoose, onPortrait, portraitLabel, canWear = true, home, bare, worn, brim }: Props) {
  const t = useT();
  const label = portraitLabel ?? t(bare ? 'rail.choose' : 'rail.fit');
  const target = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const [floating, setFloating] = useState<{ key: string; dx: number; dy: number; over: boolean } | null>(null);
  function hit(e: PointerEvent) {
    const box = target.current?.getBoundingClientRect();
    return !!box && e.clientX >= box.left - 10 && e.clientX <= box.right + 10 &&
      e.clientY >= box.top - box.height * 0.35 && e.clientY <= box.bottom + 10;
  }
  function release() { drag.current = null; setFloating(null); }

  return <div className={styles.rail} data-home={home || undefined} data-hat-rail="">
    <div ref={target} className={styles.target} data-over={floating?.over || undefined}>
      {worn && !isStarter(worn) && worn.hat.status === 'ready' &&
        <span className={styles.worn} data-tier={worn.hat.rarity}>{worn.hat.rarity}</span>}
      {onPortrait && (brim ?
        <BrimTarget {...brim} hint={label} onTap={onPortrait} /> :
        <button className={styles.portrait} type="button" onClick={onPortrait} aria-label={label} />)}
    </div>
    {items.map(({ key, gift }, i) => {
      const current = floating?.key === key ? floating : null;
      const title = hatTitle(gift.hat, t);
      const sample = sampleTier(gift), tier = sample ?? gift.hat.rarity;
      const tag = sample ? t('rail.sample', { tier }) : tier === 'N' ? '' : tier;
      return <button key={key} type="button" className={styles.hanger} data-tier={tier}
        data-dragging={!!current || undefined} data-slot={i}
        aria-label={t(canWear ? 'rail.wear' : 'rail.view', { name: title }) + (tag ? ' · ' + tag : '') + (gift.giverName ? ' · ' + gift.giverName : '')}
        style={current ? { transform: 'translate(' + current.dx + 'px, ' + current.dy + 'px) scale(1.38)' } : undefined}
        onPointerDown={e => {
          if (!canWear || !e.isPrimary || e.button !== 0 || drag.current) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) < 6) return;
          d.moved = true;
          setFloating({ key, dx, dy, over: hit(e) });
        }}
        onPointerCancel={release} onLostPointerCapture={release}
        onPointerUp={e => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          release();
          if (!d.moved || hit(e)) onChoose(items[i]!);
        }}
        onClick={e => { if (!canWear || e.detail === 0) onChoose(items[i]!); }}>
        <span className={styles.art}><TileArt hat={gift.hat} /></span>
        {tag && <span className={styles.tag}>{tag}</span>}
      </button>;
    })}
  </div>;
}
