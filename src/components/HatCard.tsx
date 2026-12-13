'use client';

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useLocale, useT } from '@/components/I18n';
import { useDialogFocus } from '@/components/Sheet';
import { hatContext, drawHatArt } from './hatCanvas';
import { hatCardCopy } from '@/lib/hatCardCopy';
import { cardNumber, giverLabel, hatTitle, tierLine } from '@/lib/labels';
import { isStarter, sampleTier } from '@/shared/display';
import type { Skin } from '@/shared/hats/render';
import type { PublicGift } from '@/shared/types';

const ART_W = 460, ART_H = 380;     // the art canvas, as in the prototype
const FLIP_MS = 420, FLASH_MS = 1050;

/** The prototype's sparkle texture: random pastel dots on a 180 px tile, made once. Dots near an edge are drawn
 *  again on the opposite side, so the tile wraps with no seam however it is shifted. */
const TILE = 180;
let noise: string | null = null;
function sparkle(): string {
  if (noise) return noise;
  const c = document.createElement('canvas'); c.width = c.height = TILE;
  const x = hatContext(c); if (!x) return '';
  for (let i = 0; i < 520; i++) {
    x.fillStyle = 'hsla(' + Math.floor(Math.random() * 360) + ',100%,80%,' + (0.4 + Math.random() * 0.6) + ')';
    const px = Math.random() * TILE, py = Math.random() * TILE, r = Math.random() * 1.3 + 0.3;
    for (const dx of [-TILE, 0, TILE]) for (const dy of [-TILE, 0, TILE]) {
      x.beginPath(); x.arc(px + dx, py + dy, r, 0, Math.PI * 2); x.fill();
    }
  }
  try { return (noise = c.toDataURL()); }
  catch { return ''; }
}

/** The drifting sparkles of SSR and UR cards: [left %, top %, size px, delay s]. */
const STARS: readonly (readonly [number, number, number, number])[] = [
  [9, 7, 20, 0], [82, 12, 16, 1.3], [64, 38, 12, 2.4], [14, 44, 14, 0.7], [90, 60, 18, 3.1], [42, 5, 11, 1.9], [28, 26, 12, 2.8], [88, 40, 15, 0.4],
];   // all over the picture window or its frame, never over the note or the giver line
/** Tiers with foil: the drag hint invites the light to move only where there is foil to catch it. */
const FOILED: ReadonlySet<string> = new Set(['R', 'SR', 'SSR', 'UR']);

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export interface HatCardProps {
  gift: PublicGift;
  /**
   * 'reveal': the hat just came out of the box (spec-2 §4). The card arrives face down, flips over and flashes under the
   * headline; its button is 「去给 TA 戴上」 (onClose), and onAnother (when given) offers 「换一顶再开」. The stage already
   * played the chime and shimmer of the opening, so the card adds only its flip.
   * 'worn' (default): a hat on the page, tapped to look at; the button puts the card back.
   */
  mode?: 'reveal' | 'worn';
  /** Worn: put the card back. Reveal: put the hat on (to the aim pad); also Escape. */
  onClose(): void;
  /** Reveal: let this hat go and pick another (the try it took stays spent). */
  onAnother?(): void;
  /** Reveal: AI tries left, shown on the 「换一顶再开」 button; null for the operator (no count). At 0 the button is not shown. */
  anotherLeft?: number | null;
  /** Reveal: the stage did not play the opening's sounds (the card came up without the lid popping): a UR card chimes itself. */
  chime?: boolean;
  /** A visitor viewing a worn hat: report this gift (asked once inside the card first). */
  onReport?(): Promise<boolean>;
  /** The page owner viewing a worn hat: take it off the page (asked once inside the card first). Wins over onReport. */
  onRemove?(): Promise<boolean>;
  /** Worn mode, the page owner: put this hat on the head or take it off (it stays on the page); `worn` says which it is now. */
  onWear?(): void;
  worn?: boolean;
  play(name: 'whoosh' | 'shimmer'): void;
}

/** A hat's card (the prototype's .card): flip, foil layers that follow the finger, name, tier, giver, note, date.
 *  Its look follows the hat's tier (`data-tier`, spec-2 §5): N plain paper, R soft sheen, SR holographic foil,
 *  SSR rainbow foil with drifting sparkles, UR gold foil with a gold stitched border and sparkles. */
export default function HatCard({ gift, mode = 'worn', onClose, onAnother, anotherLeft = null, chime = false, onReport, onRemove, onWear, worn = false, play }: HatCardProps) {
  const revealing = mode === 'reveal';
  const t = useT(), locale = useLocale();
  const overRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const artRef = useRef<HTMLCanvasElement>(null);
  const [backUp, setBackUp] = useState(() => revealing && !reducedMotion());
  const [flash, setFlash] = useState(false);
  const [headline, setHeadline] = useState(() => revealing && reducedMotion());
  const [asking, setAsking] = useState<'no' | 'yes' | 'busy' | 'sent'>('no');
  const tilt = useRef({ live: false, tx: 0, ty: 0 });
  const downOnBackdrop = useRef(false);
  const hat = gift.hat, sample = sampleTier(gift), rar = sample ?? hat.rarity;
  const showTier = !gift.self || (hat.status === 'ready' && (!isStarter(gift) || sample));
  const copy = hatCardCopy(hat, revealing || gift.self ? null : gift.giverName, locale, t);
  const title = hatTitle(hat, t);
  const sounds = useRef(play);
  useEffect(() => { sounds.current = play; });

  useDialogFocus(overRef, true);

  // The hat: the AI picture when there is one, else the knitted hat.
  useEffect(() => {
    const g = hatContext(artRef.current); if (!g) return;
    const paint = (skin: Skin) => drawHatArt(g, skin, ART_W, ART_H, 276);
    const knit: Skin = { spec: hat.spec, img: null, meta: null, mix: 0 };
    paint(knit);
    const image = hat.image; if (!image) return;
    let off = false;
    const im = new Image(); im.src = image.url;
    im.decode().then(() => { if (!off) paint({ spec: hat.spec, img: im, meta: image, mix: 1 }); }, () => { /* the knitted hat stays */ });
    return () => { off = true; };
  }, [hat]);

  // A revealed card turns over, then flashes; the headline arrives with the flash.
  useEffect(() => {
    if (!revealing || reducedMotion()) return;
    const a = setTimeout(() => { setBackUp(false); sounds.current('whoosh'); }, FLIP_MS);
    const b = setTimeout(() => { setFlash(true); setHeadline(true); if (chime && rar === 'UR') sounds.current('shimmer'); }, FLASH_MS);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [revealing, chime, rar]);

  // Holographic tilt: follows the pointer, drifts on its own otherwise; static with reduced motion.
  useEffect(() => {
    const el = cardRef.current; if (!el) return;
    const set = (mx: number, my: number) => {
      el.style.setProperty('--mx', mx.toFixed(3)); el.style.setProperty('--my', my.toFixed(3)); el.style.setProperty('--h', Math.min(1, Math.hypot(mx, my)).toFixed(3));
    };
    if (reducedMotion()) { set(0.35, -0.2); return; }
    let raf = 0, last = performance.now(), mx = 0, my = 0, time = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
      const s = tilt.current;
      if (!s.live) { s.tx = Math.sin(time * 1.1) * 0.55; s.ty = Math.cos(time * 0.8) * 0.4; }
      const k = 1 - Math.pow(0.0005, dt); mx += (s.tx - mx) * k; my += (s.ty - my) * k; set(mx, my);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  function onMove(e: PointerEvent) {
    const r = slotRef.current?.getBoundingClientRect(); if (!r) return;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    tilt.current = { live: true, tx: clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2)), ty: clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2)) };
  }
  const calm = () => { tilt.current.live = false; };

  // The owner takes a hat off; a visitor reports it. Either is asked once, in place, before anything is sent.
  const action = onRemove
    ? { label: 'card.remove', question: 'card.removeConfirm', yes: 'card.removeYes', run: onRemove } as const
    : onReport ? { label: 'card.report', question: 'card.reportConfirm', yes: 'card.reportYes', run: onReport } as const : null;

  async function confirmAction() {
    if (!action || asking !== 'yes') return;
    setAsking('busy');
    try { setAsking(await action.run() ? 'sent' : 'yes'); }
    catch { setAsking('yes'); }
  }

  const date = new Date(gift.createdAt);
  const when = Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
  const year = Number.isNaN(date.getTime()) ? new Date().getFullYear() : date.getFullYear();
  const another = onAnother && anotherLeft !== 0
    ? (anotherLeft === null ? t('card.revealAgainFree') : t('card.revealAgain', { n: anotherLeft }))
    : null;

  return (
    <div ref={overRef} className={'over' + (revealing ? ' reveal' : '')} role="dialog" aria-modal="true" aria-label={t('card.dialog')} tabIndex={-1}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
      onPointerDown={e => { downOnBackdrop.current = e.target === e.currentTarget; }}
      onPointerUp={e => { calm(); if (!revealing && downOnBackdrop.current && e.target === e.currentTarget) onClose(); downOnBackdrop.current = false; }}
      onPointerMove={onMove} onPointerLeave={calm} onPointerCancel={calm}>
      <p className="cap" aria-live="polite">
        {revealing
          ? (headline ? <b className="headline">{t('card.headline')}</b> : null)
          : (FOILED.has(rar) ? t('card.dragHint') : null)}
      </p>
      <div ref={slotRef} className="slot" data-tier={rar}>
        <div ref={cardRef} className={'card' + (backUp ? ' backup' : '')} style={{ '--spark': `url(${sparkle()})` } as CSSProperties}>
          <div className="flip">
            <div className="side back" data-mark={t('card.back')} aria-hidden="true" />
            <div className="side front">
              <div className="art">
                <div className="holo" />
                <div className="spark" />
                <canvas ref={artRef} width={ART_W} height={ART_H} role="img" aria-label={hatTitle(hat, t)} />
                <div className="sheen" />
                <div className="glare" />
              </div>
              <div className="meta">
                <span className="ser"><span className="ser-no">{t('card.serialNo', { no: cardNumber(hat.id) })}</span>{t('card.serialYear', { year })}</span>
                {showTier && <span className="rar">{sample ? t('rail.sample', { tier: rar }) : rar}</span>}
              </div>
              <div className="nm" data-long={Array.from(title).length > 7 || undefined}>{title}</div>
              <div className="tier">{gift.self ? t(isStarter(gift) ? 'card.starter' : hat.status === 'failed' ? 'card.basic' : 'card.custom') : tierLine(hat, t)}</div>
              <div className="mat">{copy.material.replace(/ (\d+%)/g, '\u00a0$1')}</div>
              <div className="hat-perk" role="group" aria-label={t('card.perk')}>
                <strong><span aria-hidden="true">✦</span> {copy.badge}</strong>
                <span>{copy.line}</span>
              </div>
              {gift.message && <div className="msg">{gift.message}</div>}
              {/* Not signed yet at the reveal: the card names no giver, only the day it was opened. */}
              <div className="by">{!gift.self && !revealing && <span>{t('card.by', { name: giverLabel(gift.giverName, t) })}</span>}<span>{when}</span></div>
              <div className="foil" aria-hidden="true" />
              {(rar === 'SSR' || rar === 'UR') && (
                <div className="stars" aria-hidden="true">
                  {STARS.map(([x, y, size, delay]) => (
                    <i key={x + ':' + y} style={{ left: x + '%', top: y + '%', width: size, height: size, animationDelay: delay + 's' }} />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className={'flash' + (flash ? ' go' : '')} />
      </div>
      <div className="actions">
        <button type="button" className={'btn small' + (revealing ? '' : ' plain')} onClick={onClose}>{revealing ? t('card.revealGo') : t('card.putBack')}</button>
        {!revealing && onWear && <button type="button" className="btn small" onClick={onWear}>{worn ? t('gallery.unwear') : t('gallery.wear')}</button>}
      </div>
      {revealing && another && <button type="button" className="linkbtn" onClick={onAnother}>{another}</button>}
      {!revealing && action && asking === 'no' && <button type="button" className="linkbtn" onClick={() => setAsking('yes')}>{t(action.label)}</button>}
      {action && (asking === 'yes' || asking === 'busy') && (
        <div className="card-confirm" role="group" aria-label={t(action.label)}>
          <p>{t(action.question)}</p>
          <div className="actions">
            <button type="button" className="btn small plain" disabled={asking === 'busy'} onClick={() => setAsking('no')}>{t('confirm.no')}</button>
            <button type="button" className="btn small" disabled={asking === 'busy'} aria-busy={asking === 'busy'} onClick={confirmAction}>{asking === 'busy' ? t('card.busy') : t(action.yes)}</button>
          </div>
        </div>
      )}
    </div>
  );
}
