import type { PublicGift, PublicHat } from '@/shared/types';

/**
 * The gift flow on a sweater page, as a pure reducer the page drives.
 *   view → pick (sheet open)
 *     → a ready-made hat: aim at once (the hat is on the pad)
 *     → a word or a picture: opening (the closed box knits) → reveal (the box opened; the hat's card) → putOn → aim
 *   aim → sign (landed) → done (sent) → view.
 * Events that do not fit the current step are ignored, so late answers (a slow request, a cancelled opening) cannot derail it.
 */
export type Flow = { step: 'view' } | { step: 'pick' } | { step: 'opening' } | { step: 'reveal'; hat: PublicHat } | { step: 'aim'; hat: PublicHat } | { step: 'sign'; hat: PublicHat } | { step: 'done'; gift: PublicGift };
export type FlowEvent = { type: 'openPick' } | { type: 'closeSheet' } | { type: 'chosePreset'; hat: PublicHat } | { type: 'choseAi' } | { type: 'opened'; hat: PublicHat } | { type: 'makeFailed' } | { type: 'putOn' } | { type: 'landed' } | { type: 'sent'; gift: PublicGift } | { type: 'again' };

const VIEW: Flow = { step: 'view' };

export function reduce(f: Flow, e: FlowEvent): Flow {
  switch (e.type) {
    case 'openPick':                       // from aim or the reveal card: the hat in hand is let go for another one
      return f.step === 'view' || f.step === 'aim' || f.step === 'reveal' ? { step: 'pick' } : f;
    case 'closeSheet':                     // pick: nothing chosen; opening: 「不织了」; reveal / aim / sign: the hat is withdrawn
      return f.step === 'pick' || f.step === 'opening' || f.step === 'reveal' || f.step === 'aim' || f.step === 'sign' ? VIEW : f;
    case 'chosePreset':
      return f.step === 'pick' ? { step: 'aim', hat: e.hat } : f;
    case 'choseAi':
      return f.step === 'pick' ? { step: 'opening' } : f;
    case 'opened':
      return f.step === 'opening' ? { step: 'reveal', hat: e.hat } : f;
    case 'makeFailed':
      return f.step === 'opening' ? VIEW : f;
    case 'putOn':
      return f.step === 'reveal' ? { step: 'aim', hat: f.hat } : f;
    case 'landed':
      return f.step === 'aim' ? { step: 'sign', hat: f.hat } : f;
    case 'sent':
      return f.step === 'sign' ? { step: 'done', gift: e.gift } : f;
    case 'again':
      return f.step === 'done' ? VIEW : f;
  }
}
