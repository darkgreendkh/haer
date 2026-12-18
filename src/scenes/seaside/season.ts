import { rgb, type SeasonName, type SurfaceSeasonProfile } from '../../core/season';

/**
 * L6 for the harbour town: fresh green headlands in spring, the warm afternoon as first painted in summer, golden
 * cliff grass and a lower, warmer sun in autumn, and in winter a pale cool light with a dusting of snow on the
 * roofs, the headlands and the quay. The cypresses stay green; the sea keeps its colour.
 */
export const SEASIDE_SURFACE: Record<SeasonName, SurfaceSeasonProfile> = {
  spring: {
    groundMul: [0.98, 1.06, 0.96], groundTint: 0x6aa04f, groundTintMix: 0.18, snowCover: 0,
    foliageMul: [1.06, 1.1, 0.98], foliageMix: 0.4, autumnLeaves: 0, blossom: 0,
    flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
  },
  summer: {
    groundMul: [1, 1, 1], groundTint: 0x729654, groundTintMix: 0, snowCover: 0,
    foliageMul: [1, 1, 1], foliageMix: 0, autumnLeaves: 0, blossom: 0,
    flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
  },
  autumn: {
    groundMul: [1, 1, 1], groundTint: 0xa48d48, groundTintMix: 0.6, snowCover: 0,
    foliageMul: [1, 1, 1], foliageMix: 0, autumnLeaves: 0, blossom: 0,
    flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
  },
  winter: {
    groundMul: [1, 1, 1], groundTint: 0x9a9072, groundTintMix: 0.78, snowCover: 0.5,
    foliageMul: [0.78, 0.85, 0.86], foliageMix: 0.6, autumnLeaves: 0, blossom: 0,
    flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
  },
};

export const SEASIDE_SEASON = {
  spring: {
    horizon: rgb(1, 1.01, 1), zenith: rgb(1, 1.01, 1.01), sun: rgb(1, 1, 1), sunIntensity: 1,
    petals: 0.06, leaves: 0, snow: 0,
  },
  summer: {
    horizon: rgb(1, 1, 1), zenith: rgb(1, 1, 1), sun: rgb(1, 1, 1), sunIntensity: 1,
    petals: 0, leaves: 0, snow: 0,
  },
  autumn: {
    horizon: rgb(1.04, 0.99, 0.93), zenith: rgb(1, 0.98, 0.96), sun: rgb(1.04, 0.97, 0.88), sunIntensity: 0.95,
    petals: 0, leaves: 0.1, snow: 0,
  },
  winter: {
    horizon: rgb(0.95, 0.98, 1.04), zenith: rgb(0.93, 0.97, 1.03), sun: rgb(0.97, 0.99, 1.04), sunIntensity: 0.88,
    petals: 0, leaves: 0, snow: 0.3,
  },
} satisfies Record<SeasonName, Record<string, number | readonly [number, number, number]>>;
