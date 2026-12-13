'use client';

import { useT } from '@/components/I18n';
import Sheet from '@/components/Sheet';

export type DeleteState = 'no' | 'ask' | 'busy';

export interface OwnerMenuProps {
  onClose(): void;
  /** 「复制管理链接」: copies the manage link and shows it with why it matters. */
  onKey(): void;
  /** The in-place "delete this page?" confirm. */
  deleting: DeleteState;
  onDeleting(s: DeleteState): void;
  onDelete(): void;
}

export default function OwnerMenu({ onClose, onKey, deleting, onDeleting, onDelete }: OwnerMenuProps) {
  const t = useT();
  return (
    <Sheet open onClose={onClose} onBackdrop={onClose} title={t('page.manage')} className="share owner-menu" closeLabel={t('share.done')}>
      <h3 className="pick-sec">{t('owner.keyLink')}</h3>
      <p className="menu-note">{t('owner.menuKeyNote')}</p>
      <div className="actions">
        <button type="button" className="btn small plain" onClick={onKey}>{t('owner.copyKey')}</button>
      </div>
      {deleting === 'no'
        ? <button type="button" className="linkbtn" onClick={() => onDeleting('ask')}>{t('page.delete')}</button>
        : (
          <div className="sign-confirm" role="group" aria-label={t('page.delete')}>
            <p>{t('page.deleteConfirm')}</p>
            <div className="actions">
              <button type="button" className="btn small plain" disabled={deleting === 'busy'} onClick={() => onDeleting('no')}>{t('confirm.no')}</button>
              <button type="button" className="btn small" disabled={deleting === 'busy'} aria-busy={deleting === 'busy'} onClick={onDelete}>{t('page.deleteYes')}</button>
            </div>
          </div>
        )}
    </Sheet>
  );
}
