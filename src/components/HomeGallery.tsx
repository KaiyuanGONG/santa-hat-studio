'use client';

import { useEffect, useState } from 'react';
import { personalHats } from '@/lib/knitApi';
import { hatTitle } from '@/lib/labels';
import { STYLES, starterGift } from '@/shared/display';
import type { PublicHat, Starter } from '@/shared/types';
import { useLocale, useT } from './I18n';
import Sheet from './Sheet';
import TileArt from './TileArt';
import styles from './HomeGallery.module.css';

type Props = {
  mine: string | null;
  onShare(): void;
  onClose(): void;
  onDesign(): void;
  onWear(style: Starter): void;
  onTry(hat: PublicHat): void;
};

const starters = STYLES.map(style => ({ style, hat: starterGift(style).hat }));

/** Rewearing a private knit never attaches it to the public gift page. */
export default function HomeGallery({ mine, onClose, onShare, onDesign, onWear, onTry }: Props) {
  const t = useT(), zh = useLocale() === 'zh-CN';
  const [recent, setRecent] = useState<PublicHat[] | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let closed = false;
    personalHats().then(
      result => { if (!closed) setRecent(result.hats); },
      () => { if (!closed) setRecent(null); },
    );
    return () => { closed = true; };
  }, [attempt]);

  return <Sheet open title={t('home.gallery')} closeLabel={t('gallery.close')}
    onClose={onClose} onBackdrop={onClose} className={styles.sheet}>
    <div className={styles.friends}>
      {mine ? <a href={'/p/' + mine + '#gallery'} target="_blank" rel="noopener noreferrer">
        {zh ? '去主页看朋友送的帽子' : 'See gifts on my page'} <span aria-hidden="true">↗</span>
      </a> : <span>{zh ? '想收到朋友织的帽子？' : 'Want hats from friends?'}</span>}
      <button type="button" onClick={onShare}>{t('page.share')} <span aria-hidden="true">›</span></button>
    </div>
    <div className={styles.row}>
      <h3>{zh ? '我的定制' : 'My designs'}</h3>
      <button type="button" onClick={onDesign}><span aria-hidden="true">✦ </span>{t('knit.mine')}</button>
    </div>
    {recent === undefined ? <p role="status">{zh ? '正在取帽子…' : 'Loading hats…'}</p>
      : recent === null ? <button className={styles.retry} type="button" onClick={() => { setRecent(undefined); setAttempt(n => n + 1); }}>
        {zh ? '定制记录没加载出来，点此重试' : 'Could not load your designs. Try again.'}
      </button> : recent.length ? <div className={styles.shelf}>
        {recent.map(hat => <button key={hat.id} type="button" onClick={() => onTry(hat)}>
          <TileArt hat={hat} />
          <span>{hatTitle(hat, t)}</span>
          {hat.status === 'ready' && <b data-tier={hat.rarity}>{hat.rarity}</b>}
        </button>)}
      </div> : <p>{zh ? '用文字或图片定制的帽子会放在这里。' : 'Hats you design from words or photos will appear here.'}</p>}
    <div className={styles.row}>
      <h3>{zh ? '现成款' : 'Ready to wear'}</h3>
      <small>{zh ? '点一顶试戴' : 'Tap to try on'}</small>
    </div>
    <div className={styles.grid}>
      {starters.map(({ style, hat }) => <button type="button" key={style} onClick={() => onWear(style)}>
        <TileArt hat={hat} /><span>{hatTitle(hat, t)}</span>
      </button>)}
    </div>
  </Sheet>;
}
