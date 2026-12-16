'use client';

import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLocale, useT } from '@/components/I18n';
import { useDialogFocus } from '@/components/Sheet';
import { localAnchor, type LocalAnchor } from '@/lib/recommend';
import { ApiError } from '@/lib/api';
import { canvasToJpeg, takePhoto, workingCopy, type Decoded } from '@/lib/image';
import crop from './AvatarPicker.module.css';
import styles from './PhotoPicker.module.css';

export interface PickedAvatar { blob: Blob; url: string; pixels: Uint8ClampedArray; anchor?: LocalAnchor }

const OUT = 1024;                 // output side in px
const PIX = 40;                   // side of the small read used for the palette
const MAX_ZOOM = 4;               // relative to "just covers the square"

/** The working copy of the chosen picture (at most WORK px on its longer side); crop maths use its pixels. */
type Img = Decoded;
const WORK = 2048;
/** x, y: image top-left in units of the crop square's side; s: square sides per image pixel. */
type View = { x: number; y: number; s: number };

const minScale = (im: Img): number => 1 / Math.min(im.w, im.h);
function clampView(v: View, im: Img): View {
  const lo = minScale(im), s = Math.min(lo * MAX_ZOOM, Math.max(lo, v.s));
  const clampAxis = (p: number, len: number) => Math.min(0, Math.max(1 - len * s, p));
  return { s, x: clampAxis(v.x, im.w), y: clampAxis(v.y, im.h) };
}
/** Scale to `s` keeping the point (fx, fy) of the square (0..1) where it is. */
function zoomAt(v: View, s: number, fx: number, fy: number, im: Img): View {
  const k = s / v.s;
  return clampView({ s, x: fx - (fx - v.x) * k, y: fy - (fy - v.y) * k }, im);
}
const centred = (im: Img): View => { const s = minScale(im); return { s, x: (1 - im.w * s) / 2, y: (1 - im.h * s) / 2 }; };
const zoomOf = (v: View, im: Img): number => Math.log(v.s / minScale(im)) / Math.log(MAX_ZOOM);

// Overlay lifts or lowers the midtones without clipping highlights or tinting white PNG backgrounds.
// The same canvas operation works on iOS without CanvasRenderingContext2D.filter.
function applyBrightness(g: CanvasRenderingContext2D, level: number) {
  if (!level) return;
  g.save();
  g.globalCompositeOperation = 'overlay';
  g.globalAlpha = Math.abs(level) / 100;
  g.fillStyle = level > 0 ? '#fff' : '#000';
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.restore();
}

/**
 * The avatar tile in the form plus a square crop sheet. Drag to move, pinch / wheel / slider to zoom,
 * arrow keys to move and +/- to zoom. "Use this" gives a 1024×1024 JPEG (0.9), its object URL and a 40×40 RGBA read.
 */
export default function AvatarPicker({ value, onPick, onError, actionLabel }: {
  value: PickedAvatar | null; onPick(a: PickedAvatar): void; onError(code: string): void; actionLabel?: string;
}) {
  const t = useT();
  const en = useLocale() === 'en';
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<Img | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, s: 1 });
  const zoomLabel = img ? `${(view.s / minScale(img)).toFixed(2)}×` : '';
  const [brightness, setBrightness] = useState(0);
  const [phase, setPhase] = useState<'reading' | 'saving' | null>(null);
  const busy = phase !== null;
  const task = useRef<symbol | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const titleId = useId(), hintId = useId(), zoomId = useId(), brightnessId = useId();

  useEffect(() => () => img?.close(), [img]);
  useEffect(() => () => { task.current = null; }, []);
  useDialogFocus(dialogRef, img !== null);

  // Keep the resize observer attached during drags. Both gestures and resizes paint the latest view.
  const paint = useEffectEvent(() => {
    const c = canvasRef.current, box = boxRef.current; if (!c || !box || !img) return;
    const px = Math.round(box.clientWidth * Math.min(2, window.devicePixelRatio || 1));
    if (!px) return;
    // The canvas defaults to 300×150. At 1× the default width alone can match our square.
    if (c.width !== px || c.height !== px) { c.width = px; c.height = px; }
    const g = c.getContext('2d'); if (!g) return;
    g.fillStyle = '#fff'; g.fillRect(0, 0, px, px);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img.src, view.x * px, view.y * px, img.w * view.s * px, img.h * view.s * px);
    applyBrightness(g, brightness);
  });
  // Avoid exposing the browser's default 300×150 backing store for even one frame.
  useLayoutEffect(() => { paint(); }, [img, view, brightness]);
  useEffect(() => {
    const box = boxRef.current; if (!box || !img) return;
    const update = () => paint();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(box);
    window.addEventListener('resize', update);
    return () => { observer?.disconnect(); window.removeEventListener('resize', update); };
  }, [img]);

  useEffect(() => { if (img) sliderRef.current?.focus(); }, [img]);

  const close = useCallback(() => {
    task.current = null;
    pointers.current.clear();
    setPhase(null);
    setImg(null);
  }, []);

  async function onFile(input: HTMLInputElement) {
    const file = takePhoto(input);
    if (!file || task.current) return;
    const id = Symbol();
    task.current = id;
    setPhase('reading');
    try {
      const im = await workingCopy(file, WORK);
      if (id !== task.current) { im.close(); return; }
      pointers.current.clear();
      setImg(im); setView(centred(im)); setBrightness(0);
    } catch (e) {
      if (id === task.current) onError(e instanceof ApiError ? e.code : 'bad_image');
    } finally {
      if (id === task.current) { task.current = null; setPhase(null); }
    }
  }

  async function use() {
    if (!img || task.current) return;
    const id = Symbol();
    task.current = id;
    setPhase('saving');
    const c = document.createElement('canvas'), p = document.createElement('canvas');
    try {
      c.width = c.height = OUT;
      const g = c.getContext('2d'); if (!g) throw new ApiError('bad_image', 0);
      g.fillStyle = '#fff'; g.fillRect(0, 0, OUT, OUT); g.imageSmoothingQuality = 'high';
      g.drawImage(img.src, -view.x / view.s, -view.y / view.s, 1 / view.s, 1 / view.s, 0, 0, OUT, OUT);
      applyBrightness(g, brightness);
      const [blob, anchor] = await Promise.all([canvasToJpeg(c, 0.9), localAnchor(c)]);
      if (id !== task.current) return;
      p.width = p.height = PIX;
      const pg = p.getContext('2d', { willReadFrequently: true }); if (!pg) throw new ApiError('bad_image', 0);
      pg.drawImage(c, 0, 0, PIX, PIX);
      const pixels = pg.getImageData(0, 0, PIX, PIX).data;
      onPick({ blob, url: URL.createObjectURL(blob), pixels, anchor });
      close();
    } catch (e) {
      if (id === task.current) onError(e instanceof ApiError ? e.code : 'bad_image');
    } finally {
      c.width = c.height = p.width = p.height = 0;
      if (id === task.current) { task.current = null; setPhase(null); }
    }
  }

  // Pointer gestures: one pointer drags, two pinch.
  const rel = (e: { clientX: number; clientY: number }) => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  function onDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, rel(e));
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    const ps = pointers.current, prev = ps.get(e.pointerId); if (!prev || !img) return;
    const now = rel(e);
    if (ps.size === 1) {
      setView(v => clampView({ ...v, x: v.x + now.x - prev.x, y: v.y + now.y - prev.y }, img));
    } else if (ps.size === 2) {
      const other = [...ps.entries()].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(now.x - other.x, now.y - other.y);
      const mx = (now.x + other.x) / 2, my = (now.y + other.y) / 2, pmx = (prev.x + other.x) / 2, pmy = (prev.y + other.y) / 2;
      if (d0 > 0.01) setView(v => { const z = zoomAt(v, v.s * (d1 / d0), pmx, pmy, img); return clampView({ ...z, x: z.x + mx - pmx, y: z.y + my - pmy }, img); });
    }
    ps.set(e.pointerId, now);
  }
  function onUp(e: PointerEvent<HTMLDivElement>) { pointers.current.delete(e.pointerId); }
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!img) return;
    const step = 0.03, mv: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (mv[e.key]) { e.preventDefault(); const [dx, dy] = mv[e.key]; setView(v => clampView({ ...v, x: v.x + dx, y: v.y + dy }, img)); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); setView(v => zoomAt(v, v.s * 1.1, 0.5, 0.5, img)); }
    else if (e.key === '-') { e.preventDefault(); setView(v => zoomAt(v, v.s / 1.1, 0.5, 0.5, img)); }
  }

  // Wheel zoom on desktop; React's wheel listener is passive, so attach our own.
  useEffect(() => {
    const box = boxRef.current; if (!box || !img) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = box.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      setView(v => zoomAt(v, v.s * Math.exp(-e.deltaY * 0.0015), fx, fy, img));
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, [img]);

  return (
    <>
      <label className={actionLabel ? 'btn small plain ' + styles.picker : 'avatar-tile ' + styles.picker + (value ? ' has' : ' btn snow home-try')} aria-busy={!img && phase === 'reading'}>
        <input type="file" accept="image/*" aria-label={actionLabel ?? t(value ? 'home.changeAvatar' : 'home.try')}
          disabled={busy || !!img} onChange={e => void onFile(e.currentTarget)} />
        {value
          // eslint-disable-next-line @next/next/no-img-element -- a local object URL; next/image adds nothing here
          ? <><img src={value.url} alt={t('home.avatarAlt')} /><span className="avatar-tile-tag">{t('home.changeAvatar')}</span></>
          : <span>{actionLabel ?? t('home.try')}</span>}
      </label>

      {img && createPortal(
        <div className="crop-backdrop" onPointerDown={e => { if (phase !== 'saving' && e.target === e.currentTarget) close(); }}>
          <div ref={dialogRef} tabIndex={-1} className="sheet open crop" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={hintId}
            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); if (phase !== 'saving') close(); } }}>
            <h2 id={titleId}>{t('home.cropTitle')}</h2>
            <p id={hintId}>{t('home.cropHint')}</p>
            <div ref={boxRef} className="crop-box" tabIndex={0} aria-label={t('home.cropHint')}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}>
              <canvas ref={canvasRef} width={300} height={300} />
            </div>
            <div className={'crop-zoom ' + crop.controls}>
              <label htmlFor={zoomId}>{t('home.cropZoom')}</label>
              <input ref={sliderRef} id={zoomId} type="range" min={0} max={1} step={0.01} value={zoomOf(view, img)} aria-valuetext={zoomLabel} disabled={busy}
                onChange={e => { const z = Number(e.target.value); setView(v => zoomAt(v, minScale(img) * Math.pow(MAX_ZOOM, z), 0.5, 0.5, img)); }} />
              <span aria-hidden="true">{zoomLabel}</span>
              <label htmlFor={brightnessId}>{en ? 'Brightness' : '亮度'}</label>
              <input id={brightnessId} type="range" min={-30} max={30} value={brightness} disabled={busy}
                onChange={e => setBrightness(e.target.valueAsNumber)} />
              <button type="button" className={crop.reset} aria-label={en ? 'Reset brightness' : '还原亮度'}
                disabled={busy || brightness === 0} onClick={() => setBrightness(0)}>{en ? 'Reset' : '还原'}</button>
            </div>
            <div className={'crop-actions ' + crop.actions}>
              <label className={'btn small plain ' + styles.picker} aria-disabled={busy} aria-busy={phase === 'reading'}>
                {t('home.cropAnother')}
                <input type="file" accept="image/*" aria-label={t('home.cropAnother')} disabled={busy}
                  onChange={e => void onFile(e.currentTarget)} />
              </label>
              <button type="button" className="btn small" onClick={use} disabled={busy} aria-busy={phase === 'saving'}>{t('home.cropUse')}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
