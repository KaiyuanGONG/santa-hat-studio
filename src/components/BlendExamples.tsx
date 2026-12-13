'use client';

import { useState } from 'react';
import { useLocale } from './I18n';
import styles from './BlendExamples.module.css';

const samples = [
  ['ginger', '橘猫', 'Cat'], ['samoyed', '雪地狗狗', 'Dog'],
  ['anime', '漫画', 'Anime'], ['mono', '黑白照', 'B&W'],
] as const;

/** The same four fictional model trials as in the release notes. The originals
 * and finished portraits are lazy-loaded static examples, never live jobs. */
export default function BlendExamples() {
  const zh = useLocale() === 'zh-CN';
  const [picked, setPicked] = useState(0);
  const sample = samples[picked];
  return <div className={styles.examples}>
    <div className={styles.pair} key={sample[0]}>
      {(['before', 'after'] as const).map((step, index) => {
        const label = zh ? (index ? '融合实测' : '原图') : (index ? 'AI blend' : 'Original');
        return <figure key={step}>
          {/* eslint-disable-next-line @next/next/no-img-element -- two small static webp thumbnails */}
          <img alt={sample[zh ? 1 : 2] + ' · ' + label} width={480} height={480}
            src={'/examples/blend/' + sample[0] + '-' + step + '.webp'} />
          <figcaption>{label}</figcaption>
        </figure>;
      })}
      <span aria-hidden="true">→</span>
    </div>
    <div className={styles.tabs} role="group" aria-label={zh ? '切换融合示例' : 'Example portraits'}>
      {samples.map(([id, name, en], i) => <button key={id} type="button" onClick={() => setPicked(i)} aria-pressed={i === picked}>{zh ? name : en}</button>)}
    </div>
  </div>;
}
