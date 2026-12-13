// Saving the owner's worn choice: one request at a time, only the newest choice sent next, the page reconciled with
// what the server holds once every request has answered, and a refused save rolled back. No React: the page drives it.

export interface WornSaver {
  /** The owner chose `worn` (already shown): save it. */
  choose(worn: string[]): void;
  /** A gift left the page (taken off by the owner): it is dropped from what is held and wanted. */
  forget(giftId: string): void;
  /** A fresh page read: what the server holds, unless a save is under way (its answer will say). */
  sync(serverWorn: string[]): void;
  held(): string[];
  /** A choice is being saved or waits to be: what the page shows is newer than any read of the server. */
  pending(): boolean;
}

export interface WornSaverOptions {
  initial: string[];
  send(worn: string[]): Promise<string[]>;
  /** Every save answered: the server holds `worn` (the page should show exactly this). */
  onSaved(worn: string[]): void;
  /** A save was refused: the server still holds `worn` (put it back) and `error` says why. */
  onFailed(worn: string[], error: unknown): void;
}

export function createWornSaver(o: WornSaverOptions): WornSaver {
  let held = o.initial, want: string[] | null = null, busy = false;
  const gone = new Set<string>();
  const live = (ids: string[]) => ids.filter(id => !gone.has(id));

  async function run(): Promise<void> {
    if (busy) return;                     // the running loop sends the newest choice when its request answers
    busy = true;
    try {
      while (want) {
        const sent = want; want = null;
        try {
          held = live(await o.send(sent));
        } catch (e) {
          // Refused because a gift in it was taken off meanwhile: not the owner's doing. Send the choice without it.
          if (sent.some(id => gone.has(id))) { want ??= live(sent); continue; }
          want = null;
          o.onFailed(held, e);
          return;
        }
      }
      o.onSaved(held);
    } finally {
      busy = false;
    }
  }

  return {
    choose(worn) { want = worn; void run(); },
    forget(giftId) { gone.add(giftId); held = live(held); if (want) want = live(want); },
    sync(serverWorn) { if (!busy && !want) held = live(serverWorn); },
    held: () => held,
    pending: () => busy || want !== null,
  };
}
