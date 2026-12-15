'use client';

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/components/I18n';
import Sheet from '@/components/Sheet';
import TileArt from './TileArt';
import { giverLabel, hatCounts, hatTitle } from '@/lib/labels';
import { bestFirst, galleryOrder, galleryStats, shownPercent } from '@/app/p/[slug]/pageData';
import { isStarter, mainGift, displayOf, starterGift, sampleTier, STYLES } from '@/shared/display';
import { ACHIEVEMENT_IDS, achievements, type AchievementId } from '@/shared/score';
import type { PublicGift, PublicPage, Starter } from '@/shared/types';
import styles from './GallerySheet.module.css';

/** Tiles this far above or below the scrolled window draw their hat ahead of time; further away they let it go. */
const NEAR_MARGIN = '320px 0px';

type Watch = (el: Element, onNear: (near: boolean) => void) => () => void;

export interface GallerySheetProps {
  open: boolean;
  onClose(): void;
  page: PublicPage;
  /** The page owner: each tile gets a wear toggle. */
  owner: boolean;
  shareAction?: ReactNode;
  /** A tile was tapped: show its card. */
  onOpen(gift: PublicGift): void;
  /** The owner tapped a tile's wear toggle. */
  onToggle(giftId: string): void;
  onPin(giftId: string): void;
  /** Changes the style of the original starter gift, never its id. */
  onStyle?(style: Starter): void;
}

/**
 * 展馆: every hat on the page as a little card on a shelf, newest first and the owner's own first hat last, under a
 * plaque with the score, the per-tier counts, how the page ranks, and the achievement chips. Tiles draw their hat only
 * while they are near the scrolled window (one IntersectionObserver for all), so hundreds of hats stay light.
 */
export default function GallerySheet({ open, onClose, page, owner, shareAction, onOpen, onToggle, onPin, onStyle }: GallerySheetProps) {
  const t = useT();
  const gridRef = useRef<HTMLUListElement>(null);
  const watcher = useRef<{ io: IntersectionObserver | null; cbs: Map<Element, (near: boolean) => void> }>({ io: null, cbs: new Map() });
  const [chip, setChip] = useState<AchievementId | null>(null);
  // Stable callbacks for the tiles (memoised: a wear toggle re-renders only the tiles it changes).
  const latest = useRef({ onOpen, onToggle, onPin });
  useEffect(() => { latest.current = { onOpen, onToggle, onPin }; });
  const openTile = useCallback((g: PublicGift) => latest.current.onOpen(g), []);
  const toggleTile = useCallback((id: string) => latest.current.onToggle(id), []);

  const pinTile = useCallback((id: string) => latest.current.onPin(id), []);
  const stats = useMemo(() => galleryStats(page), [page]);
  const gifts = useMemo(() => galleryOrder(page).map(g => isStarter(g) ? starterGift(page.display?.starter ?? 'classic', g) : g), [page]);
  const earned = useMemo(() => new Set(achievements(page.gifts)), [page]);
  const main = mainGift(page), worn = main?.id;
  const featured = displayOf(page).featured;
  const tiers = bestFirst(stats.counts);
  const achOrder = useMemo(() => [...ACHIEVEMENT_IDS].sort((a, b) => Number(earned.has(b)) - Number(earned.has(a))), [earned]);   // earned first (a stable sort)

  /** One observer, rooted at the sheet's scroller, tells each tile whether it is near enough to draw. */
  const watch = useCallback<Watch>((el, onNear) => {
    const w = watcher.current;
    if (typeof IntersectionObserver !== 'function') { onNear(true); return () => {}; }
    if (!w.io) {
      const root = gridRef.current?.closest('.sheet') ?? null;
      w.io = new IntersectionObserver(entries => { for (const e of entries) w.cbs.get(e.target)?.(e.isIntersecting); }, { root, rootMargin: NEAR_MARGIN });
    }
    w.cbs.set(el, onNear); w.io.observe(el);
    return () => { w.cbs.delete(el); w.io?.unobserve(el); };
  }, []);
  useEffect(() => () => { watcher.current.io?.disconnect(); watcher.current.io = null; }, []);

  const pct = shownPercent(page.percentile);   // hidden below 1 %

  return (
    <Sheet open={open} onClose={onClose} onBackdrop={onClose} closeLabel={t('gallery.close')} className="gallery"
      title={<>{t('gallery.title')} <small>{hatCounts(stats.friends, gifts.length, t)}</small></>}>
      <div className="gal-plaque">
        <div className="gal-score">
          <b>{t('gallery.score', { score: stats.score })}</b>
          {pct !== null && <span>{t('score.percentile', { pct })}</span>}
        </div>
        {owner && shareAction && <div className={styles.share}>{shareAction}</div>}
        {tiers.length > 0 && (
          <ul className="gal-tiers">
            {tiers.map(([r, n]) => (
              <li key={r} data-tier={r}><span className="rar" aria-hidden="true">{r}</span><span aria-hidden="true">×{n}</span><span className="sr">{t('gallery.tierCount', { tier: t(`tier.${r}`), n })}</span></li>
            ))}
          </ul>
        )}
      </div>

      <div className="gal-ach" role="group" aria-label={t('gallery.achTitle')}>
        {achOrder.map(id => {
          const on = earned.has(id);
          return (
            <button key={id} type="button" className={'ach' + (on ? ' on' : '')} aria-expanded={chip === id} onClick={() => setChip(c => (c === id ? null : id))}>
              <span aria-hidden="true">{on ? '★' : '☆'}</span>{t(`ach.${id}`)}<span className="sr">{' · ' + (on ? t('gallery.achDone') : t('gallery.achTodo'))}</span>
            </button>
          );
        })}
      </div>
      {chip && <p className={'gal-how' + (earned.has(chip) ? ' on' : '')} aria-live="polite">{t(`ach.${chip}.how`)}</p>}

      {owner && onStyle && gifts.length > stats.friends && (
        <StarterShelf open={open} current={isStarter(main) ? page.display?.starter ?? 'classic' : undefined} onStyle={onStyle} />
      )}
      <p className="gal-tip">
        {stats.friends === 0 ? t('gallery.empty') : owner ? t('gallery.wearHint', { n: 4 }) : t('gallery.selfNote')}
      </p>

      <ul ref={gridRef} className={'gal-grid' + (owner ? ' owner' : '')}>
        {gifts.map(g => <Tile key={g.id} gift={g} worn={worn === g.id} pinned={featured.includes(g.id)} onPin={pinTile} owner={owner} watch={watch} onOpen={openTile} onToggle={toggleTile} />)}
      </ul>
    </Sheet>
  );
}

/** Style choices stay outside the gift grid, score and pin controls. */
function StarterShelf({ open, current, onStyle }: { open: boolean; current?: Starter; onStyle(style: Starter): void }) {
  const t = useT(), hint = useId();
  const rack = useRef<HTMLDivElement>(null);
  const hats = useMemo(() => STYLES.map(style => ({ style, hat: starterGift(style).hat })), []);
  useLayoutEffect(() => {
    const row = rack.current;
    if (!open || !row) return;
    const selected = row.querySelector<HTMLButtonElement>('[aria-pressed=true]');
    // Scroll only the horizontal strip, not the gallery or the page behind it.
    if (selected && (selected.offsetLeft < row.scrollLeft || selected.offsetLeft + selected.offsetWidth > row.scrollLeft + row.clientWidth)) {
      row.scrollLeft = selected.offsetLeft - (row.clientWidth - selected.offsetWidth) / 2;
    }
  }, [open, current]);

  return (
    <div className={styles.shelf}>
      <div className={styles.heading}>
        <strong>{t('gallery.self')}</strong>
        <span id={hint}>{t('gallery.stylesHint')}</span>
      </div>
      <div className={styles.rack} ref={rack} role="group" aria-label={t('gallery.self')} aria-describedby={hint}>
        {hats.map(({ style, hat }) => {
          const selected = style === current, name = hatTitle(hat, t), image = hat.image;
          return (
            <button type="button" className={styles.choice} key={style} data-starter-style={style}
              aria-pressed={selected} aria-label={t('gallery.wearName', { name })}
              onKeyDown={event => {
                const button = event.currentTarget;
                const next = event.key === 'ArrowRight' ? button.nextElementSibling
                  : event.key === 'ArrowLeft' ? button.previousElementSibling : null;
                if (next instanceof HTMLButtonElement) { event.preventDefault(); next.focus(); }
              }}
              onClick={() => { if (!selected) onStyle(style); }}>
              <span className={styles.art} aria-hidden="true">
                {image && (
                  // eslint-disable-next-line @next/next/no-img-element -- reuse the local, pre-sized WebP from the fitting room, including its earflaps
                  <img src={image.url} alt="" width={image.w} height={image.h} draggable={false} decoding="async" />
                )}
              </span>
              <span>{name}</span>
              {selected && <span className={styles.check} aria-hidden="true">✓</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface TileProps { pinned: boolean; onPin(id: string): void; gift: PublicGift; worn: boolean; owner: boolean; watch: Watch; onOpen(g: PublicGift): void; onToggle(id: string): void }

/** One hat on the shelf: a small card in its tier's frame, the giver under it, and (for the owner) a wear toggle under the shelf. */
const Tile = memo(function Tile({ gift, worn, pinned, owner, watch, onOpen, onToggle, onPin }: TileProps) {
  const t = useT();
  const ref = useRef<HTMLLIElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => { const el = ref.current; return el ? watch(el, setNear) : undefined; }, [watch]);
  const hat = gift.hat, by = gift.self ? t(isStarter(gift) ? 'gallery.self' : 'gallery.custom') : giverLabel(gift.giverName, t);
  const sample = sampleTier(gift), tier = sample ?? hat.rarity;
  const tiers = gift.self && hat.status === 'failed' ? [t('card.basic')] : sample ? [t('rail.sample', { tier })] : isStarter(gift) ? [] : [t(`tier.${tier}`)];
  const name = [hatTitle(hat, t), ...tiers, by, ...(worn ? [t('gallery.worn')] : [])].join(' · ');
  const which = gift.self ? by : t('gallery.hatFrom', { by });
  return (
    <li ref={ref} className={'gal-cell' + (worn ? ' worn' : '')}>
      <button type="button" className="gal-tile" data-tier={tier} aria-label={name} onClick={() => onOpen(gift)}>
        <span className="gal-art">{near && <TileArt hat={hat} />}</span>
        {(!gift.self || (hat.status === 'ready' && (!isStarter(gift) || sample))) && <span className="rar" aria-hidden="true">{sample ? t('rail.sample', { tier }) : tier}</span>}
        {worn && <span className="gal-worn" aria-hidden="true">{t('gallery.worn')}</span>}
        {!gift.self && hat.source === 'word' && hat.word &&
          <bdi className="gal-word" aria-hidden="true">{hat.word}</bdi>}
        <span className="gal-by" aria-hidden="true">{by}</span>
      </button>
      <span className="gal-plank" aria-hidden="true" />
      {owner && (
        <button type="button" className={'gal-toggle' + (worn ? ' on' : '')} onClick={() => onToggle(gift.id)}
          aria-label={worn ? t('gallery.unwearName', { name: which }) : t('gallery.wearName', { name: which })}>
          <span className="gal-toggle-in">{worn ? t('gallery.unwear') : t('gallery.wear')}</span>
        </button>
      )}
      {owner && !isStarter(gift) && !worn && (
        <button type="button" className="gal-pin" aria-pressed={pinned} onClick={() => onPin(gift.id)}>
          {t(pinned ? 'gallery.unpin' : 'gallery.pin')}
        </button>
      )}
    </li>
  );
});
