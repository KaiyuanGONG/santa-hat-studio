import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useT } from '@/components/I18n';
import { useToast } from '@/components/Toast';
import { verifyOwner } from '@/lib/api';
import { persisted, readStore, readTab, rememberOwner, subscribeStore, writeTab } from '@/lib/browserStore';
import { createdKey, dropHash, manageLink, ownerKeyFromHash, plainPageUrl, restoredKey } from '@/lib/ownership';
import { isWeChat } from '@/lib/wechat';

const loadOwnerKey = () => import('@/components/OwnerKeySheet');

/** Private-link handling is isolated from all public sharing actions. */
export function useOwnerAccess(slug: string) {
  const t = useT(), toast = useToast();
  const owner = useSyncExternalStore(subscribeStore, () => readStore('owner:' + slug) !== null, () => false);
  const alive = useRef(true), verifications = useRef(0);
  useLayoutEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const [keyLink, setKeyLink] = useState<string | null>(null);      // the manage link sheet is open, showing this link
  const pendingKey = useRef<string | null>(null);                    // a manage link whose check could not be answered
  const [keyRetry, setKeyRetry] = useState<'no' | 'ask' | 'busy'>('no');   // 「网络不太好，再试一次」 under the label
  const [inviteNext, setInviteNext] = useState(false);
  const [warnWechat, setWarnWechat] = useState(false);

  // A manage link (`#k=<token>`), on arrival or as a hash change on the open page (a pasted link): the fragment leaves
  // the address bar and the history entry before anything else can read it, then the token is checked. A valid one is
  // stored (replacing an older token); a definite "not the owner" changes nothing stored. When the answer is unknown
  // (offline, busy server) the key stays in memory for this page view, with a retry.
  // Inside WeChat the webview's own "copy link / forward" menu keeps the URL the page was loaded with, fragment and
  // all; so once the key is stored the page is loaded again at its plain address (the welcome is said after that).
  async function checkKey(token: string): Promise<void> {
    const seq = ++verifications.current;
    const answer = await verifyOwner(slug, token);
    if (!alive.current || seq !== verifications.current) return;
    if (answer === 'unknown') { pendingKey.current = token; setKeyRetry('ask'); toast(t('owner.retry')); return; }
    pendingKey.current = null; setKeyRetry('no');
    if (answer === 'owner') {
      const saved = rememberOwner(slug, token);
      if (saved && reloadPlainInWeChat()) return;
      if (!saved) {
        setWarnWechat(isWeChat());
        setKeyLink(manageLink(window.location.origin, slug, token));
        return;
      }
      toast(t('owner.restored'));
    }
    else toast(t('owner.badKey'));
  }
  /** In WeChat: load the plain page URL in place of the manage link (no history entry). True when it did. */
  function reloadPlainInWeChat(restored = true): boolean {
    if (!isWeChat()) return false;
    if (restored) try { sessionStorage.setItem(restoredKey(slug), '1'); } catch { /* storage unavailable: no welcome after the reload */ }
    window.location.replace(plainPageUrl(window.location.href));
    return true;
  }
  function retryKey(): void {
    const token = pendingKey.current;
    if (!token || keyRetry === 'busy') return;
    setKeyRetry('busy');
    void checkKey(token);
  }
  const onKeyHash = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    onKeyHash.current = () => {
      const token = ownerKeyFromHash(window.location.hash);
      if (!token) return;
      dropHash();
      verifications.current++;
      if (persisted('owner:' + slug, token)) { reloadPlainInWeChat(false); return; }   // already ours: still keep the key out of WeChat's menu
      void checkKey(token);
    };
  });
  useLayoutEffect(() => {
    onKeyHash.current();
    const on = () => onKeyHash.current();
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // A manage link just reloaded at its plain address in WeChat (checkKey): the welcome it would have said.
  useEffect(() => {
    let restored = false;
    try { restored = sessionStorage.getItem(restoredKey(slug)) !== null; sessionStorage.removeItem(restoredKey(slug)); } catch { /* storage unavailable */ }
    if (restored && readStore('owner:' + slug) !== null) toast(t('owner.restored'));
  }, [slug, t, toast]);   // the key is read once: a re-run finds it gone

  // Just made on the home screen (this tab): the manage link is shown once. A reload does not show it again.
  useEffect(() => {
    const created = readTab(createdKey(slug));
    const token = readStore('owner:' + slug);
    if (!created || !token) return;
    loadOwnerKey().then(() => {
      if (!alive.current) return;
      writeTab(createdKey(slug), null);
      setInviteNext(true);
      setKeyLink(manageLink(window.location.origin, slug, token));
    }, () => { /* the sheet's code did not load: the manage link stays in the owner menu (the flag stays for a reload) */ });
  }, [slug]);

  /** 「复制管理链接」: copied at once where the clipboard works, and shown with why it matters. */
  async function showKey(): Promise<void> {
    const token = readStore('owner:' + slug);
    if (!token) { toast(t('error.notOwner')); return; }
    const link = manageLink(window.location.origin, slug, token);
    setKeyLink(link);
    try { await navigator.clipboard.writeText(link); toast(t('owner.keyCopied')); } catch { /* the sheet's field and button are there */ }
  }

  function closeKey() {
    setKeyLink(null);
    setInviteNext(false);
  }

  return { owner, keyLink, inviteNext, warnWechat, keyRetry, showKey, retryKey, closeKey };
}
