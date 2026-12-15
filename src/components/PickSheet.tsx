'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useT } from '@/components/I18n';
import Sheet from '@/components/Sheet';
import { hatContext, drawHatArt } from './hatCanvas';
import { useToast } from '@/components/Toast';
import { takePhoto } from '@/lib/image';
import { oddsLine, presetCaption } from '@/lib/labels';
import { PRESETS, type PresetId } from '@/shared/hats/kit';
import { RARITIES, type Rarity } from '@/shared/rarity';
import { WORD_MAX } from '@/shared/limits';
import { cleanText, limitGraphemes } from '@/shared/text';
import styles from './PhotoPicker.module.css';
import pick from './PickSheet.module.css';

/** The ready-made hats a friend may give (spec-2 §2), in this order. */
export const PICK_PRESETS: readonly PresetId[] = ['classic', 'shiba', 'girl', 'gold', 'love', 'deer'];
const TILE = 84;   // css px

function PresetTile({ id, onPick }: { id: PresetId; onPick(id: PresetId): void }) {
  const t = useT();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current, g = hatContext(c); if (!c || !g) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = Math.round(TILE * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, TILE, TILE);
    drawHatArt(g, { spec: PRESETS[id], img: null, meta: null, mix: 0 }, TILE, TILE, 62);
  }, [id]);
  return (
    <button type="button" className="opt" onClick={() => onPick(id)}>
      <canvas ref={ref} aria-hidden="true" />
      <b>{t(`hat.${id}`)}</b>
      <span>{presetCaption(id, t)}</span>
    </button>
  );
}

export interface PickSheetProps {
  open: boolean;
  name: string;
  onClose(): void;
  onPreset(id: PresetId): void;
  onWord(word: string): void;
  onAvatar(file: File): void;
  /** AI makes (a word or a picture) this visitor has left on this page; null for the operator (no limit, no tries line). */
  triesLeft: number | null;
  /**
   * The operator only: the tier forced on AI makes (null = rolled as usual), and its setter. Absent for everyone else:
   * then the row is not rendered at all. Ready-made hats are always N (the server ignores a tier for them).
   */
  tier?: { value: Rarity | null; set(r: Rarity | null): void };
}

/** The operator's 「指定稀有度」 row: random or one of the five tiers, sent as `rarity` with AI makes. */
function TierRow({ value, set }: { value: Rarity | null; set(r: Rarity | null): void }) {
  const t = useT();
  const labelId = useId();
  const choices: (Rarity | null)[] = [null, ...RARITIES];
  return (
    <div className="tier-row" role="radiogroup" aria-labelledby={labelId}>
      <span id={labelId} className="tier-row-label">{t('admin.tier')}</span>
      <span className="tier-row-opts">
        {choices.map(r => (
          <button key={r ?? 'random'} type="button" role="radio" aria-checked={value === r} data-tier={r ?? undefined}
            className={'tier-opt' + (value === r ? ' on' : '')} onClick={() => set(r)}>
            {r ?? t('admin.random')}
          </button>
        ))}
      </span>
    </div>
  );
}

/**
 * Start with a word that reminds the giver of their friend. At zero tries
 * the ready-made hats stay available without an AI request.
 */
export default function PickSheet({ open, name, onClose, onPreset, onWord, onAvatar, triesLeft, tier }: PickSheetProps) {
  const t = useT(), toast = useToast();
  const [word, setWord] = useState('');
  const wordNoteId = useId(), photoNoteId = useId(), triesId = useId();
  const out = triesLeft === 0;
  const describedBy = (id: string) => triesLeft === null ? id : id + ' ' + triesId;

  function knit(e: FormEvent) {
    e.preventDefault();
    if (out) return;
    const w = cleanText(word, WORD_MAX);
    if (!w) { toast(t('pick.needWord')); return; }
    onWord(w);
    setWord('');
  }

  return (
    <Sheet open={open} onClose={onClose} title={t('pick.title', { name })} onBackdrop={onClose} closeLabel={t('pick.close')} className={'pick ' + pick.sheet}>
      {triesLeft !== null && (
        <p id={triesId} className={'tries ' + pick.balance + (out ? ' out' : '')} aria-live="polite">
          {t('pick.body')} <strong>{out ? t('pick.exhausted') : t('pick.triesLeft', { n: triesLeft })}</strong>
          {!out && <> <span>· {t('pick.countNote')}</span></>}
        </p>
      )}
      {tier && <TierRow value={tier.value} set={tier.set} />}
      {!out && (
        <>
          <form className={'row ' + pick.word} onSubmit={knit}>
            <input
              value={word} placeholder={t('pick.wordPlaceholder')} aria-label={t('pick.wordLabel')} enterKeyHint="go" autoComplete="off"
              aria-describedby={describedBy(wordNoteId)}
              onChange={e => setWord((e.nativeEvent as InputEvent).isComposing ? e.target.value : limitGraphemes(e.target.value, WORD_MAX))}
              onCompositionEnd={e => setWord(limitGraphemes(e.currentTarget.value, WORD_MAX))}
            />
            <button type="submit" className="btn small">{t('pick.knit')}</button>
          </form>
          <div className={'word-samples ' + pick.ideas} role="group" aria-label={t('pick.ideas')}>
            {(['pick.snow', 'pick.cherry', 'pick.short'] as const).map(key =>
              <button type="button" key={key} data-selected={word === t(key) || undefined} onClick={() => setWord(t(key))}>{t(key)}</button>)}
          </div>
          <p className="pick-word-note" id={wordNoteId}>{t('pick.wordNote')}</p>
          <label className={'opt me ' + styles.picker + ' ' + pick.photo}>
            <input type="file" accept="image/*" aria-label={t('pick.avatar')} aria-describedby={describedBy(photoNoteId)} disabled={!open}
              onChange={e => { const f = takePhoto(e.currentTarget); if (open && f) onAvatar(f); }} />
            <span className="opt-sample" role="img" aria-label={t('pick.example')}>
              <span className="example-avatar" aria-hidden="true" />
              <span aria-hidden="true">→</span>
              <span className="example-hat" aria-hidden="true" />
            </span>
            <span className="opt-text">
              <b>{t('pick.avatar')}</b>
              <span>{t('pick.avatarSub')}</span>
              <span id={photoNoteId} className="opt-note">{t('pick.avatarNote')}</span>
            </span>
          </label>
        </>
      )}
      <h3 className="pick-sec">{t('pick.presets')}<small>{t('pick.free')}</small></h3>
      <div className={'opts ' + pick.tiles}>
        {PICK_PRESETS.map(id => <PresetTile key={id} id={id} onPick={onPreset} />)}
      </div>
      <details className="pick-odds">
        <summary>{t('pick.oddsTitle')}</summary>
        <p>{t('pick.odds', { odds: oddsLine('avatar') })}</p>
        <p>{t('pick.wordOdds', { odds: oddsLine('word') })}</p>
        <p>{t('pick.presetOdds', { odds: oddsLine('preset') })}</p>
        <p>{t('pick.fallback')}</p>
        <p>{t(tier ? 'admin.terms' : 'pick.terms')}</p>
      </details>
    </Sheet>
  );
}
