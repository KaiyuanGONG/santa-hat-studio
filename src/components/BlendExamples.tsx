'use client';

import { useState } from 'react';
import { useLocale } from './I18n';
import styles from './BlendExamples.module.css';

const samples = [
  ['ginger', '橘猫', 'Cat'], ['samoyed', '雪地狗狗', 'Dog'],
  ['anime', '漫画', 'Anime'], ['mono', '黑白照', 'B&W'],
] as const;

/** Static comparisons from actual model trials. Switching never starts a job. */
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
    <p className={styles.tip}>{zh
      ? '定制的帽子也能融合。先大致戴好，AI 会顺着头型和画风重画帽子。'
      : 'Custom hats work too. Set a rough fit and AI will redraw the hat to match your portrait.'}</p>
  </div>;
}
