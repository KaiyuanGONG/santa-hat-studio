'use client';

import dynamic from 'next/dynamic';
import { useSyncExternalStore } from 'react';

const AdminSheet = dynamic(() => import('@/components/AdminSheet'), { ssr: false });

/** Fired on window once the operator cookie is set: a page re-reads its payload (viewer.admin). */
export const ADMIN_ON_EVENT = 'santa:admin-on';
const HASH_EVENT = 'santa:hash';

function subscribe(cb: () => void): () => void {
  window.addEventListener('hashchange', cb); window.addEventListener(HASH_EVENT, cb);
  return () => { window.removeEventListener('hashchange', cb); window.removeEventListener(HASH_EVENT, cb); };
}
const isAdminHash = () => window.location.hash === '#admin';

/** Takes `#admin` off the address bar (no navigation) and tells the door. */
function clearHash(): void {
  if (isAdminHash()) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  window.dispatchEvent(new Event(HASH_EVENT));
}

/** On every page: `#admin` in the address bar opens the operator's sheet (its code loads only then). */
export default function AdminDoor() {
  const open = useSyncExternalStore(subscribe, isAdminHash, () => false);
  if (!open) return null;
  return <AdminSheet onClose={clearHash} onOn={() => { clearHash(); window.dispatchEvent(new Event(ADMIN_ON_EVENT)); }} />;
}
