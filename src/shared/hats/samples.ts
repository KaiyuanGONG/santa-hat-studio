import type { KnitIdeaId } from './ideas';

/** Approved cutouts for the featured designs, shared by the picker and the renderer. */
export const samples = {
  wCats: 'idea-orange', wBerries: 'idea-milk', wRest: 'idea-leave',
} as const satisfies Partial<Record<KnitIdeaId, string>>;

export const sampleArt = (id: string) =>
  Object.hasOwn(samples, id) ? samples[id as keyof typeof samples] : undefined;
