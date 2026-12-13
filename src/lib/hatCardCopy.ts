import { hash, type PresetId } from '@/shared/hats/kit';
import type { Locale } from '@/shared/messages';
import { kitPerks, otherPerks, photoRecipes, wordRecipes } from '@/shared/messages/hatPerks';
import type { PublicHat, Starter } from '@/shared/types';
import { hatMaterial, type Translate } from './labels';

/** Stable across a reveal, a signed gift and copies of the artwork. No device, name, gift ID or tier in the seed. */
function perkFor(hat: PublicHat) {
  const { source, spec } = hat;
  const word = source === 'word' ? hat.word?.normalize('NFKC').trim().toLowerCase() : undefined;
  if (word) {
    const rule = wordRecipes.find(([, pattern]) => pattern.test(word));
    if (rule) return rule[2];
  }
  if (source === 'avatar') {
    const photo = photoRecipes.get(spec.topper) ?? photoRecipes.get(spec.pattern);
    if (photo) return photo;
  } else if (Object.hasOwn(kitPerks, spec.id)) {
    return kitPerks[spec.id as PresetId | Starter];
  }
  const seed = hash(source + ':' + (word || spec.id) + ':' + spec.seed);
  return otherPerks[seed % otherPerks.length]!;
}

export function hatCardCopy(hat: PublicHat, giver: string | null, locale: Locale, t: Translate) {
  const [badge, line, recipe] = hat.spec.card?.[locale] ?? perkFor(hat)[locale];
  const material = recipe ? t('card.material', { material: recipe }) : hatMaterial(hat, giver, t);
  return { badge, line, material };
}
