import { readFileSync } from 'node:fs';
import { expect, request as apiRequest, type APIRequestContext, type Page } from '@playwright/test';

import type { StageDebug } from '../src/sweater/stage';

export type Stage = StageDebug;
declare global { interface Window { __stage?: () => Stage } }

/** Resolves when `predicate(window.__stage())` holds (polled in the page). */
export async function waitForStage(page: Page, predicate: (s: Stage) => boolean, timeout = 15_000): Promise<void> {
  await page.waitForFunction(
    `(() => { const f = window.__stage; if (!f) return false; return (${predicate.toString()})(f()); })()`,
    undefined,
    { timeout, polling: 50 },
  );
}

/**
 * A quick upward flick on the stage's canvas, as one burst of pointer events: down at (x, y) (unless `down: false`, for
 * a pointer already held), six moves of 34 px upward, up. The events are dispatched in one task, so the flick's speed
 * is the gesture's and never the machine's. One test (gift-loop: "a real mouse drag") still drives the browser's own
 * input pipeline over real frames.
 * (Moves sent one by one through the browser's input pipeline are each held until the next frame is drawn; under CPU
 * load a frame of this canvas can take 200 ms, so a 34 px step per frame read as a slow drag or a pause before release,
 * and the stage rightly answered "too slow": that was the operator fling test's intermittent failure.)
 */
export async function flick(page: Page, x: number, y: number, o: { pointerId?: number; pointerType?: string; down?: boolean } = {}): Promise<void> {
  await page.evaluate(([px, py, id, type, down]) => {
    const canvas = document.querySelector('canvas')!, box = canvas.getBoundingClientRect();
    const send = (kind: string, dy: number) => canvas.dispatchEvent(new PointerEvent(kind, {
      clientX: box.left + px, clientY: box.top + py - dy, pointerId: id, pointerType: type, isPrimary: true, bubbles: true, cancelable: true,
    }));
    if (down) send('pointerdown', 0);
    for (let i = 1; i <= 6; i++) send('pointermove', 34 * i);
    send('pointerup', 204);
  }, [x, y, o.pointerId ?? 11, o.pointerType ?? 'touch', o.down ?? true] as const);
}

/** Fling the hat on the aim pad upward (a quick flick from where it sits). */
export async function flingUp(page: Page): Promise<void> {
  const fly = await page.evaluate(() => window.__stage?.().fly ?? null);
  expect(fly, 'a hat is on the pad').not.toBeNull();
  await flick(page, fly!.x, fly!.y);
}

export async function createPageViaApi(request: APIRequestContext, name = '小满'): Promise<{ slug: string; ownerToken: string }> {
  const created = await request.post('/api/pages', {
    multipart: { name, avatar: { name: 'a.png', mimeType: 'image/png', buffer: readFileSync('e2e/fixtures/avatar.png') } },
  });
  expect(created.status()).toBe(201);
  const { page, ownerToken } = await created.json();
  return { slug: page.slug, ownerToken };
}

/** The operator key e2e/serve.mjs gives both servers (ADMIN_KEY). */
export const E2E_ADMIN_KEY = 'e2e-operator-key-0123456789';

/**
 * A friend's ready-made hat given through the API from a device of its own (a fresh request context with its own
 * cookies: the context that created the page is its owner, and an owner cannot give to their own page).
 */
export async function friendGiftViaApi(baseURL: string, slug: string, giverName = '阿柴'): Promise<{ id: string }> {
  const friend = await apiRequest.newContext({ baseURL });
  try {
    const made = await friend.post('/api/hats', { multipart: { slug, type: 'preset', preset: 'classic' } });
    expect(made.status()).toBe(200);
    const { hat } = await made.json();
    const sent = await friend.post(`/api/pages/${slug}/gifts`, { data: { hatId: hat.id, giverName, message: '' } });
    expect(sent.status()).toBe(201);
    return await sent.json();
  } finally {
    await friend.dispose();
  }
}
