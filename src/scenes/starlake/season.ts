import { rgb, type SeasonName, type SurfaceSeasonProfile } from '../../core/season';

/**
 * L6 for the night lake: a few early fireflies and blossom on the shore trees in spring, the full firefly meadow in
 * summer (as first painted), golden reeds, turning trees and drifting leaves in autumn, and in winter snow on the
 * shore and the pines with flakes falling past the lanterns, the lake itself still open and full of stars.
 */
export const STARLAKE_SURFACE: Record<SeasonName, SurfaceSeasonProfile> = {
  spring: {
    groundMul: [0.98, 1.05, 0.97], groundTint: 0x5d8a48, groundTintMix: 0.1, snowCover: 0,
    foliageMul: [1.1, 1.14, 0.98], foliageMix: 0.4, autumnLeaves: 0, blossom: 0.7,
    flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
  },
  summer: {
    groundMul: [1, 1, 1], groundTint: 0x5e8a4c, groundTintMix: 0, snowCover: 0,
    foliageMul: [1, 1, 1], foliageMix: 0, autumnLeaves: 0, blossom: 0,
    flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
  },
  autumn: {
    groundMul: [1, 1, 1], groundTint: 0x7f6c3e, groundTintMix: 0.45, snowCover: 0,
    foliageMul: [1, 1, 1], foliageMix: 0, autumnLeaves: 0.8, blossom: 0,
    flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
  },
  winter: {
    groundMul: [1, 1, 1], groundTint: 0x6b6650, groundTintMix: 0.5, snowCover: 0.8,
    foliageMul: [0.72, 0.8, 0.82], foliageMix: 0.6, autumnLeaves: 0, blossom: 0,
    flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
  },
};

export const STARLAKE_SEASON = {
  spring: { fireflies: 0.35, petals: 0.08, leaves: 0, snow: 0, moon: 1, fill: rgb(1, 1, 1) },
  summer: { fireflies: 1, petals: 0, leaves: 0, snow: 0, moon: 1, fill: rgb(1, 1, 1) },
  autumn: { fireflies: 0.12, petals: 0, leaves: 0.3, snow: 0, moon: 1, fill: rgb(1.03, 1, 0.96) },
  // Snow gives back the moonlight: a touch brighter and cooler.
  winter: { fireflies: 0, petals: 0, leaves: 0, snow: 0.5, moon: 1.12, fill: rgb(1.08, 1.12, 1.2) },
} satisfies Record<SeasonName, Record<string, number | readonly [number, number, number]>>;
