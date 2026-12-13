'use client';

import { useLocale } from './I18n';
import styles from './StudioLinks.module.css';

/** External links never receive page slugs, owner fragments or referrals. */
export default function StudioLinks() {
  const zh = useLocale() === 'zh-CN';
  return <nav className={styles.links} aria-label={zh ? '更多作品和源码' : 'More projects and source code'}>
    <a href="https://noreason.fun/" target="_blank" rel="noopener noreferrer">
      NoReason.fun <span>{zh ? '更多小玩意' : 'More toys'}</span><span aria-hidden="true"> ↗</span>
    </a>
    <a href="https://github.com/KaiyuanGONG/santa-hat-studio" target="_blank" rel="noopener noreferrer">
      GitHub <span>{zh ? '源码' : 'Source'}</span><span aria-hidden="true"> ↗</span>
    </a>
  </nav>;
}
