import { rgb, type SeasonName, type SurfaceSeasonProfile } from '../../core/season';

/**
 * L6 for the summit, which is snowy all year: the season is in its light and weather. Summer is softer and warmer
 * with less snow blowing, autumn sun is low and golden, winter is the deepest blue with the most spindrift and a
 * few flakes falling, spring sits between. Nothing on the ridge itself recolours.
 */
const NEUTRAL: SurfaceSeasonProfile = {
  groundMul: [1, 1, 1], groundTint: 0xffffff, groundTintMix: 0, snowCover: 0,
  foliageMul: [1, 1, 1], foliageMix: 0, autumnLeaves: 0, blossom: 0,
  flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
};
export const SNOWPEAK_SURFACE: Record<SeasonName, SurfaceSeasonProfile> = {
  spring: NEUTRAL,
  summer: NEUTRAL,
  autumn: NEUTRAL,
  winter: NEUTRAL,
};

export const SNOWPEAK_SEASON = {
  spring: {
    horizon: rgb(1, 1, 1), zenith: rgb(1, 1, 1), sun: rgb(1, 1, 1), sunIntensity: 1, spindrift: 0.75, snow: 0.08,
  },
  summer: {
    horizon: rgb(1.02, 1.01, 0.99), zenith: rgb(1.02, 1.01, 1), sun: rgb(1.02, 1, 0.97), sunIntensity: 1.02, spindrift: 0.45, snow: 0,
  },
  autumn: {
    horizon: rgb(1.04, 1, 0.94), zenith: rgb(1, 0.98, 0.97), sun: rgb(1.05, 0.97, 0.88), sunIntensity: 0.95, spindrift: 0.7, snow: 0,
  },
  winter: {
    horizon: rgb(0.96, 0.98, 1.03), zenith: rgb(0.92, 0.96, 1.04), sun: rgb(0.97, 0.99, 1.04), sunIntensity: 0.92, spindrift: 1, snow: 0.4,
  },
} satisfies Record<SeasonName, Record<string, number | readonly [number, number, number]>>;
