import { z } from 'zod';
import { STARTERS, type PageDisplay } from '@/shared/types';

const range = (min: number, max: number) => z.number().finite().min(min).max(max);

// Keep in sync with set_page_display in 0010. Only these fields may be published.
export const displaySchema = z.strictObject({
  main: z.uuid().nullable(),
  featured: z.array(z.uuid()).max(4).refine(ids => new Set(ids).size === ids.length),
  starter: z.enum(STARTERS).optional(),
  fit: z.strictObject({
    mode: z.enum(['photo', 'patch']),
    x: range(0, 1), y: range(0, 1), w: range(0.15, 1.55), tilt: range(-1.3, 1.3),
    zoom: range(1, 4), dx: range(-1.5, 1.5), dy: range(-1.5, 1.5),
  }).nullable(),
});

export function allVisible(display: PageDisplay, ids: Set<string>): boolean {
  return (display.main === null || ids.has(display.main)) && display.featured.every(id => ids.has(id));
}

/** A missing main hat restores automatic selection. An explicit bare head is still a choice. */
export function visibleDisplay(display: PageDisplay | null | undefined, ids: Set<string>): PageDisplay | null {
  if (!display || (display.main !== null && !ids.has(display.main))) return null;
  return { ...display, featured: display.featured.filter(id => ids.has(id)) };
}
