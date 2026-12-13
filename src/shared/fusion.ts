/** No production allowance is inferred by the client. */
export type FusionStatus = {
  enabled: boolean;
  remaining: number;
  bonus: number;
  earned: boolean;
};

export const FUSION_VERSION = 'portrait-v1';
export const FUSION_MAX_BYTES = 4_300_000;
