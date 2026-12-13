'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { createStage, type HintKey, type Stage, type StageDebug, type StageHat, type StagePage } from '@/sweater/stage';
import type { Anchor, Palette, PortraitFit } from '@/shared/types';

declare global { interface Window { __stage?: () => StageDebug } }

/** The parts of a PublicPage the stage needs; `slug` (with the avatar url) identifies the page. */
export interface SweaterStagePage { fit?: PortraitFit | null; slug?: string; name: string; avatarUrl: string; anchor: Anchor; palette: Palette }
export interface SweaterStageProps {
  page: SweaterStagePage; hats: StageHat[]; labelBottom: number; muted: boolean;
  /** The top edge of the page's bottom dock (hint and buttons), in canvas px: the gift box and the hat on the pad stay above it. */
  dockTop?: number;
  /** True while a sheet or card covers the stage: it stops stepping and drawing (the last frame stays). */
  paused: boolean;
  onHint?(k: HintKey): void; onReady?(): void;
  /** The stage could not be made (no 2D canvas, or creating it threw): the page carries on without the sweater. */
  onFail?(): void;
  onLanded?(hat: StageHat): void; onHatTap?(hat: StageHat): void;
  stageRef?: RefObject<Stage | null>;
  /** What screen readers hear for the canvas (pass t('stage.label')). */
  ariaLabel?: string;
}

const e2e = process.env.NEXT_PUBLIC_E2E === '1';
const keyOf = (p: SweaterStagePage): string => (p.slug ?? '') + '|' + p.avatarUrl;

/** Loads the avatar for the patch; if it cannot be read, a plain square in the page colour stands in. */
async function loadAvatar(url: string, fallback: string): Promise<CanvasImageSource> {
  try { const im = new Image(); im.src = url; await im.decode(); return im; }
  catch {
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const x = c.getContext('2d'); if (x) { x.fillStyle = fallback; x.fillRect(0, 0, 4, 4); }
    return c;
  }
}
const toStagePage = (p: SweaterStagePage, avatar: CanvasImageSource): StagePage => ({ name: p.name, home: p.slug?.startsWith('home:'), fit: p.fit, avatar, anchor: p.anchor, palette: p.palette });

/** The whole-page sweater canvas. Creates the stage once per mount; callbacks always see the latest props. */
export default function SweaterStage(props: SweaterStageProps) {
  const { page, labelBottom, dockTop, muted, paused } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const latest = useRef(props);
  const shown = useRef<SweaterStagePage | null>(null);
  const [created, setCreated] = useState(0);
  const pageKey = keyOf(page);
  useEffect(() => { stage.current?.setFit?.(page.fit); }, [page.fit, created]);

  useEffect(() => { latest.current = props; });

  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    let off = false, ro: ResizeObserver | null = null, made: Stage | null = null, unlisten: (() => void) | null = null;
    const first = latest.current.page;
    loadAvatar(first.avatarUrl, first.palette.bg).then(avatar => {
      if (off) return;
      const p = latest.current, cb = () => latest.current;
      let s: Stage;
      try {
        if (!canvas.getContext('2d')) throw new Error('no 2D canvas');
        s = createStage({
          canvas, page: toStagePage(first, avatar), hats: p.hats, labelBottom: p.labelBottom, dockTop: p.dockTop, muted: p.muted,
          reducedMotion: !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
          onHint: k => cb().onHint?.(k), onReady: () => cb().onReady?.(), onLanded: h => cb().onLanded?.(h),
          onHatTap: h => cb().onHatTap?.(h),
        });
      } catch {
        cb().onFail?.();
        return;
      }
      made = s;
      s.setPaused(p.paused);
      stage.current = s; shown.current = first;
      if (p.stageRef) p.stageRef.current = s;
      const onResize = () => s.resize(latest.current.labelBottom, latest.current.dockTop);
      if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(onResize); ro.observe(canvas); }
      else { window.addEventListener('resize', onResize); unlisten = () => window.removeEventListener('resize', onResize); }   // older in-app browsers
      if (e2e) window.__stage = () => s.debug();
      setCreated(n => n + 1);                        // lets the page effect catch up with a page that changed while loading
    });
    return () => {
      off = true; ro?.disconnect(); unlisten?.();
      if (made) {
        made.destroy();
        const ref = latest.current.stageRef; if (ref && ref.current === made) ref.current = null;
        if (e2e) delete window.__stage;
      }
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    const s = stage.current, previous = shown.current;
    if (!s || (previous && keyOf(previous) === pageKey)) return;
    let off = false; const p = latest.current.page;
    if (p.slug?.startsWith('home:') && previous?.slug?.startsWith('home:') && previous.avatarUrl === p.avatarUrl) {
      shown.current = p;
      s.setHomeName(p.name);
      return;
    }
    loadAvatar(p.avatarUrl, p.palette.bg).then(avatar => {
      if (off || stage.current !== s) return;
      shown.current = p; s.setPage(toStagePage(latest.current.page, avatar), latest.current.hats);
    });
    return () => { off = true; };
  }, [pageKey, created]);

  useEffect(() => { stage.current?.setMuted(muted); }, [muted]);
  useEffect(() => { stage.current?.setPaused(paused); }, [paused, created]);
  useEffect(() => { stage.current?.resize(labelBottom, dockTop); }, [labelBottom, dockTop]);

  return <canvas ref={canvasRef} role="img" aria-label={props.ariaLabel} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />;
}
