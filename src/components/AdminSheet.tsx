'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useLocale, useT } from '@/components/I18n';
import Sheet from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { ADMIN_KEY_MIN_LENGTH } from '@/shared/limits';
import { adminLogin } from '@/lib/api';

const copy = {
  'zh-CN': {
    title: '站长入口',
    key: '站长密码',
    go: '打开站长模式',
    short: `站长密码至少需要 ${ADMIN_KEY_MIN_LENGTH} 个字符，请检查粘贴的内容。`,
    bad: '登录未通过。请核对站长密码，若已多次尝试，请一小时后再试。',
    offline: '暂时连接不上，请稍后重试。',
    close: '关闭',
  },
  'en': {
    title: 'Operator',
    key: 'Operator key',
    go: 'Turn on operator mode',
    short: `Use at least ${ADMIN_KEY_MIN_LENGTH} characters. Check the pasted key.`,
    bad: 'Check your operator key. If you’ve tried several times, wait an hour and retry.',
    offline: 'Couldn’t connect. Please try again later.',
    close: 'Close',
  },
};

/**
 * The operator's door, opened by `#admin` on any page: one password field and a button. The key goes to
 * POST /api/admin only; it is never stored, and the field goes with the sheet when it closes. The server keeps all authentication refusals indistinguishable.
 */
export default function AdminSheet({ onClose, onOn }: { onClose(): void; onOn(): void }) {
  const t = useT(), toast = useToast(), words = copy[useLocale()];
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [problem, setProblem] = useState('');
  const problemId = useId();

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (busyRef.current) return;
    const submitted = key.trim();
    if (submitted.length < ADMIN_KEY_MIN_LENGTH) {
      setProblem(words.short);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setProblem('');
    try {
      if (await adminLogin(submitted)) {
        setKey('');
        toast(t('admin.on'));
        onOn();
      } else setProblem(words.bad);
    } catch { setProblem(words.offline); }
    finally { busyRef.current = false; setBusy(false); }
  }

  return (
    <Sheet open onClose={onClose} onBackdrop={onClose} title={words.title} className="admin-sheet" closeLabel={words.close}>
      <form onSubmit={e => void submit(e)}>
        <div className="row">
          <input
            type="password" value={key} onChange={e => { setKey(e.target.value); setProblem(''); }} aria-label={words.key} placeholder={words.key}
            readOnly={busy} aria-invalid={!!problem} aria-describedby={problem ? problemId : undefined}
            autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="go"
          />
        </div>
        {problem && <p id={problemId} role="alert">{problem}</p>}
        <div className="actions" style={{ marginTop: 14 }}>
          <button type="submit" className="btn small" disabled={busy || !key} aria-busy={busy}>{words.go}</button>
        </div>
      </form>
    </Sheet>
  );
}
