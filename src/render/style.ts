import * as THREE from 'three';
import { createPaperNoiseTexture, createRampData } from './textures';

export interface StyleParams {
  bands: number; softness: number; shadowTint: string; paperStrength: number;
  outlineWidth: number; outlineDarken: number; bloomStrength: number; saturation: number; vignette: number;
}

export const STYLE_PRESETS: Record<'A' | 'B' | 'C', StyleParams> = {
  /** Soft watercolour. */
  A: { bands: 3, softness: 0.35, shadowTint: '#6a6fa8', paperStrength: 0.12, outlineWidth: 0.015,
    outlineDarken: 0.55, bloomStrength: 0.35, saturation: 1.0, vignette: 0.25 },
  /** Paler, more transparent. */
  B: { bands: 2, softness: 0.5, shadowTint: '#7d86b8', paperStrength: 0.2, outlineWidth: 0.01,
    outlineDarken: 0.65, bloomStrength: 0.45, saturation: 0.9, vignette: 0.2 },
  /** Crisper storybook watercolour (default). */
  C: { bands: 3, softness: 0.15, shadowTint: '#5a5f96', paperStrength: 0.10, outlineWidth: 0.02,
    outlineDarken: 0.45, bloomStrength: 0.25, saturation: 1.08, vignette: 0.24 },
};

const RAMP_SIZE = 256;
const PAPER_SIZE = 256;
const PAPER_SEED = 7;

/** Shared uniform objects: painted and outline materials reference these directly, so updates propagate. */
export const styleUniforms = {
  uPaper: { value: createPaperNoiseTexture(PAPER_SIZE, PAPER_SEED) as THREE.Texture },
  uPaperStrength: { value: 0 },
  uShadowTint: { value: new THREE.Color() },
  uOutlineWidth: { value: 0 },
  /** Drifting cloud shadow across painted outdoor surfaces (V5): (strength, time, windX, windZ). */
  uCloudShadow: { value: new THREE.Vector4(0, 0, 1, 0.3) },
  /**
   * Procedural ground micro-detail on upward-facing painted surfaces (V3):
   * x = mode (0 off, 1 meadow, 2 cobble/stone, 3 shore pebbles, 4 wet garden, 5 wind-carved snow),
   * y = strength (0..1), z = pattern scale, w = wetness sheen.
   */
  uGroundDetail: { value: new THREE.Vector4(0, 0, 1, 0) },
};

const ramp = new THREE.DataTexture(new Uint8Array(RAMP_SIZE), RAMP_SIZE, 1, THREE.RedFormat, THREE.UnsignedByteType);
ramp.magFilter = THREE.LinearFilter;
ramp.minFilter = THREE.LinearFilter;
ramp.generateMipmaps = false;

let current: StyleParams = { ...STYLE_PRESETS.A };

/** Shared toon gradient map; applyStyle rewrites it in place (fixed size). */
export function getRampTexture(): THREE.DataTexture {
  return ramp;
}

/** Updates the shared uniforms and ramp. PostFX reads currentStyle() every frame. */
export function applyStyle(p: StyleParams): void {
  current = { ...p };
  styleUniforms.uPaperStrength.value = p.paperStrength;
  styleUniforms.uShadowTint.value.set(p.shadowTint);
  styleUniforms.uOutlineWidth.value = p.outlineWidth;
  (ramp.image.data as Uint8Array).set(createRampData(p.bands, p.softness, RAMP_SIZE));
  ramp.needsUpdate = true;
}

export function currentStyle(): StyleParams {
  return current;
}

applyStyle(STYLE_PRESETS.A);
