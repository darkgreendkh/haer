import * as THREE from 'three';

export interface ColorScript {
  /** Cool shadow tint for PostFX split-toning. */
  shadowTint: THREE.Color;
  /** Warm highlight tint for PostFX split-toning. */
  highlightTint: THREE.Color;
  /** Split-toning blend strength (0..0.25). */
  splitStrength: number;
  /** Screen-space luminance-weighted watercolour paper grain. */
  paperGrain: number;
  /** Subtle dried-pigment edge pooling strength. */
  edgePigment: number;
  /** Saturation multiplier applied on top of the active style preset. */
  saturationMul: number;
  /** Drifting cloud shadow strength on painted outdoor surfaces (0 = off). */
  cloudShadow: number;
  /** Procedural ground micro-detail (V3): [mode, strength, scale, wetness]. */
  groundDetail: [number, number, number, number];
}

/**
 * Per-scene watercolour colour scripts (V6) + ground micro-detail profiles (V3):
 * Each world feels like its own page in the same storybook — cool shadows, warm sunlit highlights,
 * delicate paper tooth, tactile ground detail and pigment edges.
 */
export const COLOR_SCRIPTS: Record<string, ColorScript> = {
  grassland: {
    shadowTint: new THREE.Color(0x6b7eb0),
    highlightTint: new THREE.Color(0xfff0cc),
    splitStrength: 0.14,
    paperGrain: 0.055,
    edgePigment: 0.055,
    saturationMul: 1.04,
    cloudShadow: 0.22,
    groundDetail: [1, 0.72, 0.85, 0],
  },
  interior: {
    shadowTint: new THREE.Color(0x6c658a),
    highlightTint: new THREE.Color(0xffe0b2),
    splitStrength: 0.13,
    paperGrain: 0.05,
    edgePigment: 0.05,
    saturationMul: 1.0,
    cloudShadow: 0,
    groundDetail: [0, 0, 1, 0],
  },
  seaside: {
    shadowTint: new THREE.Color(0x5a86b5),
    highlightTint: new THREE.Color(0xffebc2),
    splitStrength: 0.15,
    paperGrain: 0.055,
    edgePigment: 0.055,
    saturationMul: 1.05,
    cloudShadow: 0.14,
    groundDetail: [2, 0.82, 0.9, 0],
  },
  starlake: {
    shadowTint: new THREE.Color(0x4b5c96),
    highlightTint: new THREE.Color(0xe6e0f8),
    splitStrength: 0.11,
    paperGrain: 0.04,
    edgePigment: 0.04,
    saturationMul: 1.02,
    cloudShadow: 0,
    groundDetail: [3, 0.75, 0.95, 0.2],
  },
  raingarden: {
    shadowTint: new THREE.Color(0x647d8c),
    highlightTint: new THREE.Color(0xeef2e6),
    splitStrength: 0.12,
    paperGrain: 0.05,
    edgePigment: 0.06,
    saturationMul: 1.03,
    cloudShadow: 0,
    groundDetail: [4, 0.85, 1.0, 0.85],
  },
  snowpeak: {
    shadowTint: new THREE.Color(0x6988bd),
    highlightTint: new THREE.Color(0xfff4e0),
    splitStrength: 0.14,
    paperGrain: 0.045,
    edgePigment: 0.045,
    saturationMul: 1.02,
    cloudShadow: 0.08,
    groundDetail: [5, 0.88, 0.55, 0],
  },
};

export function getColorScript(sceneId: string): ColorScript {
  return COLOR_SCRIPTS[sceneId] ?? COLOR_SCRIPTS.grassland;
}
