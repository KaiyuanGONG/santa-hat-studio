'use client';

import StudioLinks from './StudioLinks';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/components/I18n';
import Sheet from '@/components/Sheet';
import { track } from '@/lib/api';
import { dataUrl } from '@/lib/dataUrl';
import { pageStackRoom, prepareAvatar, type AvatarRender, type AvatarRenderer, type AvatarShape, type ExportHat } from '@/lib/exportImage';
import { isWeChat } from '@/lib/wechat';
import type { Anchor, PortraitFit } from '@/shared/types';

export interface StageBox { w: number; h: number; labelBottom: number }

/** One rendered picture: a data URL for the <img> (long-press "save image" in WeChat does not take blob: URLs) and,
 * when asked for, an object URL for the download link. */
interface Picture { src: string; href: string | null }
export type AvatarPictures =
  | { status: 'busy' }
  | { status: 'failed' }
  | { status: 'ready'; picture: Picture };

export interface AvatarPicturesInput {
  /** Rendering happens only while enabled; turning it off lets go of everything (pictures, URLs, loaded images). */
  enabled: boolean;
  avatarUrl: string; anchor: Anchor; hats: ExportHat[];
  fit?: PortraitFit | null;
  /** The page's room for the stack (pageStackRoom). */
  room?: number;
  shape: AvatarShape;
  /** Also make an object URL for a download link. */
  link?: boolean;
}

/**
 * The avatar wearing `hats`, rendered while `enabled` (again on retry()), one shape at a time. Nothing is created or
 * kept after the inputs change, it is disabled or it unmounts: a render still running then is abandoned (its image loads
 * cancelled), object URLs are revoked and the data URLs dropped.
 */
export function useAvatarPictures(o: AvatarPicturesInput): { pictures: AvatarPictures; shape: AvatarShape; retry(): void } {
  const [attempt, setAttempt] = useState(0);
  const { enabled, avatarUrl, anchor, hats, room, fit, link = false } = o;
  // Everything the picture depends on, as one string: a new page payload with the same hats does not render again.
  const job = useMemo(
    () => (enabled ? JSON.stringify({ avatarUrl, anchor, hats: hats.map(h => ({ spec: h.spec, image: h.image })), room, fit, attempt }) : ''),
    [enabled, avatarUrl, anchor, hats, room, fit, attempt],
  );
  const [prepared, setPrepared] = useState<{ job: string; renderer: AvatarRenderer | null } | null>(null);
  const [drawn, setDrawn] = useState<{ job: string; shape: AvatarShape; picture: Picture | null }[]>([]);
  const urls = useRef<string[]>([]);

  // Load and lay out; everything goes when the job changes or the sheet goes.
  useEffect(() => {
    if (!job) return;
    const ac = new AbortController();
    let renderer: AvatarRenderer | null = null;
    prepareAvatar(JSON.parse(job) as AvatarRender, ac.signal).then(
      r => { if (ac.signal.aborted) { r.release(); return; } renderer = r; setPrepared({ job, renderer: r }); },
      () => { if (!ac.signal.aborted) setPrepared({ job, renderer: null }); },
    );
    return () => {
      ac.abort();
      renderer?.release();
      urls.current.forEach(u => URL.revokeObjectURL(u));
      urls.current = [];
      setPrepared(null);
      setDrawn([]);
    };
  }, [job]);

  const renderer = prepared && prepared.job === job ? prepared.renderer : undefined;   // null: failed
  const shape = o.shape;
  const have = drawn.find(d => d.job === job && d.shape === shape);

  // Draw and encode the shape on show, once.
  useEffect(() => {
    if (!renderer || have) return;
    let off = false;
    (async () => {
      const blob = await renderer.png(shape);
      if (off) return;
      const src = await dataUrl(blob);
      if (off) return;
      const href = link ? URL.createObjectURL(blob) : null;   // created only once nothing can abandon it
      if (href) urls.current.push(href);
      setDrawn(d => [...d, { job, shape, picture: { src, href } }]);
    })().catch(() => { if (!off) setDrawn(d => [...d, { job, shape, picture: null }]); });
    return () => { off = true; };
  }, [renderer, have, job, shape, link]);

  let pictures: AvatarPictures = { status: 'busy' };
  if (renderer === null || (have && !have.picture)) pictures = { status: 'failed' };
  else if (renderer && have?.picture) pictures = { status: 'ready', picture: have.picture };
  return { pictures, shape, retry: () => setAttempt(n => n + 1) };
}

/** The "knitting…" placeholder: while the picture renders (and while the sheet's code loads). */
export function PicturePlaceholder({ text }: { text: string }) {
  return <div className="save-pic wait" role="status">{text}</div>;
}

/** The picture itself, the placeholder while it renders, or the failure line with a retry button. */
export function AvatarPicture({ pictures, alt, onRetry }: { pictures: AvatarPictures; alt: string; onRetry(): void }) {
  const t = useT();
  if (pictures.status === 'busy') return <PicturePlaceholder text={t('save.knitting')} />;
  if (pictures.status === 'failed') {
    return (
      <div className="save-pic wait" role="alert">
        <p>{t('save.failed')}</p>
        <button type="button" className="btn small plain" onClick={onRetry}>{t('save.retry')}</button>
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- a data: URL the visitor long-presses to save; next/image would replace it
  return <img className="save-pic" src={pictures.picture.src} alt={alt} />;
}

export interface SaveSheetProps {
  slug: string;
  /** The page owner's name (the picture's alt text). */
  name: string;
  avatarUrl: string;
  anchor: Anchor;
  /** The selected hat, or the last one if called with an old stack. */
  hats: ExportHat[];
  fit?: PortraitFit | null;
  /** A separate group souvenir, loaded only when selected. */
  funHats?: ExportHat[];
  /** The page's stage (its size and the label's bottom edge): the hats get its room, so they are as big as on the page. */
  stage: StageBox;
  onClose(): void;
  shareAction?: ReactNode;
}

/** Show the fitted square immediately. Keep the optional stack independent of its layout and image loads. */
export default function SaveSheet({ slug, name, avatarUrl, anchor, hats, fit = null, funHats, stage, onClose, shareAction }: SaveSheetProps) {
  const t = useT();
  const [shape, setShape] = useState<AvatarShape>('square');
  const canStack = !!funHats && funHats.length > 1;
  const stack = canStack && shape === 'tall';
  const { pictures, shape: current, retry } = useAvatarPictures({
    enabled: true, avatarUrl, anchor, hats: stack ? funHats : hats.slice(-1), fit: stack ? undefined : fit,
    room: stack ? pageStackRoom({ ...stage, anchorY: anchor.y }) : undefined,
    shape: stack ? 'tall' : 'square', link: true,
  });
  const counted = useRef(false);
  const ready = pictures.status === 'ready' ? pictures : null;
  const wechat = isWeChat();   // mounted in the browser only (the sheet is loaded on demand)

  useEffect(() => {
    if (!ready || counted.current) return;
    counted.current = true;
    track('save', slug);
  }, [ready, slug]);

  return (
    <Sheet open onClose={onClose} onBackdrop={onClose} title={t('save.title')} className="save" closeLabel={t('save.close')}>
      {canStack && (
        <div className="save-shapes" role="group" aria-label={t('save.shape')}>
          {(['square', 'tall'] as const).map(s => (
            <button type="button" key={s} aria-pressed={current === s} onClick={() => setShape(s)}>{t(s === 'square' ? 'save.square' : 'save.tall')}</button>
          ))}
        </div>
      )}
      <div className="save-preview">
        <AvatarPicture pictures={pictures} alt={t('save.alt', { name })} onRetry={retry} />
        {ready && current === 'square' && (
          <figure className="save-round">
            {/* eslint-disable-next-line @next/next/no-img-element -- same local PNG as the full-sized preview */}
            <img src={ready.picture.src} alt="" width={68} height={68} />
            <figcaption>{t('save.round')}</figcaption>
          </figure>
        )}
      </div>
      {ready && (
        <>
          {current === 'tall' && <p className="save-line">{t('save.tallHint')}</p>}
          {/* WeChat's webview does not download blob: links: there the long-press line is the way, and says so first. */}
          <p className={'save-line' + (wechat ? ' lead' : '')}>{t('save.longPress')}</p>
        </>
      )}
      {(shareAction || (!wechat && ready?.picture.href)) && (
        <div className="actions">
          {!wechat && ready?.picture.href && <a className="btn small" href={ready.picture.href} download="santa-hat.png">{t('save.download')}</a>}
          {shareAction}
        </div>
      )}
      {ready && <StudioLinks />}
    </Sheet>
  );
}
