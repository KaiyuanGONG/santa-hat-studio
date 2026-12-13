'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useLocale, useT } from './I18n';
import Sheet from './Sheet';
import TileArt from './TileArt';
import { ApiError } from '@/lib/api';
import { makeHat, personalHats, prepareJob, waitForJob, type HatSourceInput } from '@/lib/knitApi';
import { subscribeStore } from '@/lib/browserStore';
import { downscaleImage, takePhoto } from '@/lib/image';
import { rememberJob, pendingJob, pendingUntil } from '@/lib/pendingJob';
import { hatTitle } from '@/lib/labels';
import { starterGift } from '@/shared/display';
import { customDesign, SHAPES, YARNS, type CustomDesign, type Yarn } from '@/shared/hats/custom';
import { hatFromWord } from '@/shared/hats/fromWord';
import { WORD_MAX } from '@/shared/limits';
import type { MessageKey } from '@/shared/messages';
import { limitGraphemes, normalizeWord } from '@/shared/text';
import type { PublicHat } from '@/shared/types';
import picker from './PhotoPicker.module.css';
import styles from './PersonalSheet.module.css';

const copy = {
  'zh-CN': {
    close: '关闭自织', theme: '写几个字', inspiration: '用一张图', word: '想把什么织在帽子上？',
    ideas: ['橘猫开会', '草莓牛奶', '今天不上班'], photo: '选张灵感图', change: '换张图', same: '用我的头像',
    style: '帽型', tone: '毛线色', auto: '随缘', pointy: '圣诞', beanie: '毛球', fisherman: '短帽', beret: '贝雷', earflap: '护耳',
    berry: '蔓越莓', pine: '松针绿', cream: '燕麦', lake: '湖蓝', plum: '梅紫', cocoa: '可可',
    action: '织好试戴', waiting: '在织了…', resume: '查看刚才那顶', previous: '最近织的', again: '放弃等待',
    count: '24 小时内还可试', unit: '次', none: '今天织够啦。可以继续试戴，或挑一顶织好的。',
    note: '点「织好试戴」才会把灵感发给 AI。成品可复用，发布到头像页前朋友看不到你的选择。',
    preview: '配色草图', privacy: '图案由 AI 织，成品会有变化。',
    retry: '这顶还没取到，稍后可再查看，不用重新织。', empty: '没找到这次记录，可在最近织的帽子里找找。',
    offline: '暂时没能取到最近的帽子。', load: '重试', busy: '可以先关掉，回来再看。', history: '试戴',
  },
  en: {
    close: 'Close knit studio', theme: 'A few words', inspiration: 'A picture', word: 'What should we knit?',
    ideas: ['Cat nap', 'Matcha', 'Offline'], photo: 'Pick a picture', change: 'Change', same: 'Use my photo',
    style: 'Shape', tone: 'Yarn', auto: 'Auto', pointy: 'Santa', beanie: 'Pom', fisherman: 'Cuff', beret: 'Beret', earflap: 'Flaps',
    berry: 'Berry', pine: 'Pine', cream: 'Cream', lake: 'Lake', plum: 'Plum', cocoa: 'Cocoa',
    action: 'Knit & try on', waiting: 'Knitting…', resume: 'Check my hat', previous: 'Recently knitted', again: 'Stop waiting',
    count: 'Tries left in 24h', unit: '', none: 'All knitted out for now. Try a free hat or one you already made.',
    note: 'Only “Knit & try on” sends this idea to AI. Designs can be reused. Friends see your pick only if you publish it.',
    preview: 'Sketch', privacy: 'AI adds the final details.',
    retry: 'Still waiting. Check again later without making another hat.', empty: 'No receipt found. Check your recent hats.',
    offline: 'Couldn’t load your recent hats.', load: 'Retry', busy: 'You can close this and come back.', history: 'Try',
  },
};

const receiptKey = '_personal';
type Picture = { blob: Blob; url: string };
type Props = { avatar?: Picture; onClose(): void; onTry(hat: PublicHat): void };

export default function PersonalSheet({ avatar, onTry, onClose }: Props) {
  const t = useT(), words = copy[useLocale()];
  const [mode, setMode] = useState<'word' | 'avatar'>('word');
  const [word, setWord] = useState('');
  const [photo, setPhoto] = useState<Picture>();
  const [design, setDesign] = useState<CustomDesign>({});
  const [history, setHistory] = useState<Awaited<ReturnType<typeof personalHats>> | null>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<'reading' | 'making' | null>(null);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const receipt = useSyncExternalStore(subscribeStore, () => pendingJob(receiptKey), () => null);
  const text = normalizeWord(word);
  const draft = useMemo(() => {
    const base = starterGift('classic').hat;
    const idea = mode === 'word' && text ? hatFromWord(text) : base.spec;
    return { ...base, spec: customDesign(idea, design), image: null };
  }, [text, mode, design]);
  useEffect(() => {
    let ignore = false;
    personalHats().then(data => { if (!ignore) setHistory(data); }, () => { if (!ignore) setHistory(null); });
    return () => { ignore = true; };
  }, [attempt]);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => () => { if (photo && photo.url !== avatar?.url) URL.revokeObjectURL(photo.url); }, [photo, avatar?.url]);

  async function pick(input: HTMLInputElement) {
    const file = takePhoto(input);
    if (!file || active.current) return;
    const work = new AbortController();
    active.current = work;
    setError(''); setBusy('reading');
    try {
      const blob = await downscaleImage(file);
      if (!work.signal.aborted) setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch { if (!work.signal.aborted) setError(t('error.bad_image')); }
    finally { active.current = null; setBusy(null); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (active.current) return;
    const source: HatSourceInput | null = mode === 'word'
      ? text ? { type: 'word', word: text } : null
      : photo ? { type: 'avatar', file: photo.blob } : null;
    if (!receipt && (!source || history?.triesLeft === 0)) return;
    const work = new AbortController();
    active.current = work;
    setBusy('making'); setError('');
    try {
      const id = receipt ?? await prepareJob();
      if (work.signal.aborted) return;
      if (!receipt && source) {
        rememberJob(receiptKey, id);
        try {
          const start = await makeHat('', source, undefined, id, design);
          if (!start.jobId) {
            rememberJob(receiptKey, null);
            if (!work.signal.aborted) onTry(start.hat);
            return;
          }
        } catch (e) {
          // A lost response may have created a job. Poll the signed receipt, never post again.
          if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
            rememberJob(receiptKey, null);
            throw e;
          }
        }
      }
      if (work.signal.aborted) return;
      const end = await waitForJob(id, { signal: work.signal, pendingUntil: pendingUntil(receiptKey) });
      if (work.signal.aborted) return;
      if (end.settled || end.gone) rememberJob(receiptKey, null);
      if (end.settled) onTry(end.hat);
      else setError(end.gone ? words.empty : words.retry);
    } catch (e) {
      if (!work.signal.aborted) setError(e instanceof ApiError && e.code === 'tries_exhausted' ? words.none
        : t(('error.' + (e instanceof ApiError ? e.code : 'internal')) as MessageKey) ?? t('error.internal'));
    } finally {
      active.current = null;
      if (!work.signal.aborted) { setBusy(null); setAttempt(n => n + 1); }
    }
  }

  const exhausted = history?.triesLeft === 0;
  return <Sheet open title={t('knit.mine')} closeLabel={words.close} className={styles.sheet} onClose={onClose} onBackdrop={onClose}>
    <form className={styles.form} onSubmit={submit}>
      {!receipt && !exhausted && <fieldset className={styles.design} disabled={!!busy}>
        <div className={styles.tabs}>
          <button type="button" aria-pressed={mode === 'word'} onClick={() => { setError(''); setMode('word'); }}>{words.theme}</button>
          <button type="button" aria-pressed={mode === 'avatar'} onClick={() => { setError(''); setMode('avatar'); }}>{words.inspiration}</button>
        </div>
        <div className={styles.idea}>
          <div className={styles.sketch}><TileArt hat={draft} />{words.preview}</div>
          {mode === 'word' ? <div>
            <input autoComplete="off" className={styles.word} aria-label={words.word} placeholder={words.word} value={word}
              onChange={e => setWord((e.nativeEvent as InputEvent).isComposing ? e.target.value : limitGraphemes(e.target.value, WORD_MAX))}
              onCompositionEnd={e => setWord(limitGraphemes(e.currentTarget.value, WORD_MAX))} />
            <div className={styles.ideas}>{words.ideas.map(idea =>
              <button type="button" key={idea} onClick={() => setWord(idea)}>{idea}</button>)}</div>
          </div> : <div className={styles.photo}>
            <label className={picker.picker} aria-busy={busy === 'reading'}>
              <input type="file" accept="image/*" aria-label={photo ? words.change : words.photo} onChange={e => void pick(e.currentTarget)} />
              {/* eslint-disable-next-line @next/next/no-img-element -- ephemeral input thumbnail */}
              {photo && <img alt="" src={photo.url} />}{photo ? words.change : words.photo}
            </label>
            {avatar && <button type="button" onClick={() => setPhoto(avatar)}>{words.same}</button>}
          </div>}
        </div>
        <div className={styles.options} role="group" aria-label={words.style}>
          <button type="button" aria-pressed={!design.shape} onClick={() => setDesign({ ...design, shape: undefined })}>{words.auto}</button>
          {SHAPES.map(key => <button type="button" key={key} aria-pressed={key === design.shape}
            onClick={() => setDesign({ ...design, shape: key })}>{words[key]}</button>)}
        </div>
        <div className={styles.yarns} role="group" aria-label={words.tone}>
          <button type="button" className={styles.auto} aria-pressed={!design.yarn} onClick={() => setDesign({ ...design, yarn: undefined })}>{words.auto}</button>
          {(Object.keys(YARNS) as Yarn[]).map(key => <button key={key} aria-label={words[key]} title={words[key]} type="button"
            aria-pressed={design.yarn === key} onClick={() => setDesign({ ...design, yarn: key })}>
            <span style={{ backgroundColor: YARNS[key] }} />
          </button>)}
        </div>
        <small>{words.privacy}</small>
      </fieldset>}
      {busy === 'making' && <p role="status">{words.busy}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {exhausted && !receipt ? <p>{words.none}</p> : <>
        <button className="btn small" type="submit" disabled={!!busy || (!receipt && !(mode === 'word' ? text : photo))} aria-busy={busy === 'making'}>
          {busy === 'making' ? words.waiting : receipt ? words.resume : words.action}
        </button>
        {receipt ? !busy && <button type="button" className={styles.link} onClick={() => {
          rememberJob(receiptKey, null); setError(''); setAttempt(n => n + 1);
        }}>{words.again}</button> : <small>{words.note}</small>}
      </>}
      {history && !receipt && !exhausted && <strong>{words.count} {history.triesLeft} {words.unit}</strong>}
    </form>
    {history === null && <p>{words.offline} <button type="button" className={styles.link} onClick={() => setAttempt(n => n + 1)}>{words.load}</button></p>}
    {!!history?.hats.length && <div className={styles.basket}>
      <strong>{words.previous}</strong>
      <div>{history.hats.map(hat => <button type="button" disabled={!!busy} key={hat.id}
        aria-label={words.history + ' ' + hatTitle(hat, t) + ' · ' + (hat.status === 'ready' ? hat.rarity : t('card.basic'))} onClick={() => onTry(hat)}>
        <TileArt hat={hat} /><span data-tier={hat.rarity}>{hat.status === 'ready' ? hat.rarity : t('card.basic')}</span>
      </button>)}</div>
    </div>}
  </Sheet>;
}
