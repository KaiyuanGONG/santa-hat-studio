'use client';

import { useT } from '@/components/I18n';
import type { MessageKey } from '@/shared/messages';

const LINES: Record<'friend' | 'owner', MessageKey[]> = {
  friend: ['guide.f1', 'guide.f2', 'guide.f3'],
  owner: ['guide.o1', 'guide.o2'],
};

/**
 * First-visit guidance: a small paper label of numbered lines above the hint (never over the stage's middle, never
 * modal). A tap on it dismisses it; the page also dismisses it at the visitor's first real action.
 */
export default function Guide({ who, onDismiss }: { who: 'friend' | 'owner'; onDismiss(): void }) {
  const t = useT();
  return (
    <button type="button" className="label guide" data-guide={who} onClick={onDismiss}>
      <span className="guide-brief">{t(who === 'owner' ? 'guide.ownerBrief' : 'guide.friendBrief')}</span>
      {LINES[who].map((k, i) => (
        <span key={k} className="guide-line"><b aria-hidden="true">{i + 1}</b>{t(k)}</span>
      ))}
      <span className="guide-ok">{t('guide.ok')}</span>
    </button>
  );
}
