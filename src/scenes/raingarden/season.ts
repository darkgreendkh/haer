import { hexRGB, rgb, type SeasonName, type SurfaceSeasonProfile } from '../../core/season';

/**
 * L6 for the walled garden: blossom on the trees in spring, lush in summer (as first painted), turning trees and
 * leaf-strewn lawns in autumn, and in winter a cold rain with wet snow settling in patches on the lawns and the wall
 * tops. The hedges and box edging stay green all year; the greenhouse stays warm inside.
 */
export const RAINGARDEN_SURFACE: Record<SeasonName, SurfaceSeasonProfile> = {
  spring: {
    groundMul: [0.98, 1.06, 0.96], groundTint: 0x587a44, groundTintMix: 0.12, snowCover: 0,
    foliageMul: [1.12, 1.16, 0.98], foliageMix: 0.5, autumnLeaves: 0, blossom: 0.85,
    flowerDensity: 1, petalTint: 0xfbe6ec, petalMix: 0.25, stemTint: 0x67a641, stemMix: 0.3,
  },
  summer: {
    groundMul: [1, 1, 1], groundTint: 0x4f6e45, groundTintMix: 0, snowCover: 0,
    foliageMul: [1, 1, 1], foliageMix: 0, autumnLeaves: 0, blossom: 0,
    flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
  },
  autumn: {
    groundMul: [1, 1, 1], groundTint: 0x7d6a3c, groundTintMix: 0.45, snowCover: 0,
    foliageMul: [1, 1, 1], foliageMix: 0, autumnLeaves: 0.85, blossom: 0,
    flowerDensity: 0.35, petalTint: 0xc29a5c, petalMix: 0.85, stemTint: 0x8a7a3e, stemMix: 0.6,
  },
  winter: {
    groundMul: [1, 1, 1], groundTint: 0x6f6a52, groundTintMix: 0.55, snowCover: 0.62,
    foliageMul: [0.72, 0.8, 0.82], foliageMix: 0.6, autumnLeaves: 0, blossom: 0,
    flowerDensity: 0, petalTint: 0xffffff, petalMix: 0, stemTint: 0x7a7350, stemMix: 0.6,
  },
};

export const RAINGARDEN_SEASON = {
  spring: {
    rain: 1, petals: 0.15, leaves: 0, snow: 0, shrubBloom: 1, light: 1,
    sky: rgb(1, 1.01, 1), treeline: hexRGB(0x435440),
  },
  summer: {
    rain: 1, petals: 0, leaves: 0, snow: 0, shrubBloom: 1, light: 1,
    sky: rgb(1, 1, 1), treeline: hexRGB(0x3d4a40),
  },
  autumn: {
    rain: 0.85, petals: 0, leaves: 0.35, snow: 0, shrubBloom: 0, light: 0.97,
    sky: rgb(1.03, 1, 0.95), treeline: hexRGB(0x56473a),
  },
  winter: {
    // Sleet: a thinner rain with wet flakes through it.
    rain: 0.4, petals: 0, leaves: 0, snow: 0.45, shrubBloom: 0, light: 0.95,
    sky: rgb(0.97, 0.99, 1.03), treeline: hexRGB(0x4a4d4d),
  },
} satisfies Record<SeasonName, Record<string, number | readonly [number, number, number]>>;
