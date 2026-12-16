import * as THREE from 'three';
import type { BreathState } from './BreathRhythm';

/** Shared wind direction across meadow grass, wildflowers, clouds, and outdoor props. */
export const GLOBAL_WIND_DIR = new THREE.Vector2(1, 0.3).normalize();
export const GLOBAL_GUST_SPEED = 6;
export const GLOBAL_GUST_SCALE = 1 / 22;
/** Primary macro breeze cadence (~10 s, matching slow relaxed breathing). */
export const WIND_MACRO_PERIOD = 10;

/**
 * Shared uniform updated once per frame by main.ts so GPU shaders (grass, wildflowers) and JS props
 * (flags, chimes, washing lines, pinwheels, clouds) breathe with the same rolling wind (L1).
 */
export const windUniforms = {
  /** 0..1 gentle macro breeze wave (~8-12 s cadence, gently synced to BreathRhythm when seated). */
  uMacroGust: { value: 0.5 },
};

function fract(x: number): number {
  return x - Math.floor(x);
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** JS mirror of grass.ts's GLSL grassHash / grassNoise so JS props and GPU foliage stay in step. */
function hash2(ix: number, iz: number): number {
  return fract(Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453);
}

function noise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return (a + (b - a) * ux) * (1 - uz) + (c + (d - c) * ux) * uz;
}

/** Slow organic 0..1 breeze swell (8-12 s cadence); softly locks to the 10 s breath wave while seated. */
export function macroWindWave(elapsed: number, breath?: BreathState): number {
  const primary = 0.5 + 0.5 * Math.sin((elapsed * Math.PI * 2) / WIND_MACRO_PERIOD);
  const secondary = 0.5 + 0.5 * Math.sin((elapsed * Math.PI * 2) / 13.7 + 1.1);
  const natural = 0.72 * primary + 0.28 * secondary;
  if (!breath || breath.active <= 0) return natural;
  return natural + (breath.value - natural) * breath.active * 0.85;
}

/**
 * Spatial rolling gust in [0, 1] at world (x, z) and `elapsed`, mirroring grass.ts's scrolling gust
 * modulated by the macro breeze wave. Ready for props, clouds, and future audio wind hooks.
 */
export function sampleWindGust(x: number, z: number, elapsed: number, macro = macroWindWave(elapsed)): number {
  const gx = (x - elapsed * GLOBAL_GUST_SPEED) * GLOBAL_GUST_SCALE;
  const gz = z * GLOBAL_GUST_SCALE;
  const local = smoothstep(0.35, 0.8, 0.65 * noise2(gx, gz) + 0.35 * noise2(gx * 2.3 + 5, gz * 2.3 + 5));
  return Math.min(1, local * (0.65 + 0.55 * macro) + macro * 0.2);
}

export interface WindFrame {
  /** 0..1 current global breeze swell. */
  macro: number;
  /** Spatial gust in [0, 1] at any world XZ point. */
  gustAt(x: number, z: number): number;
}

let frameElapsed = 0;
/** One handle reused every frame (no per-frame object or closure). */
const sharedWindFrame: WindFrame = {
  macro: 0.5,
  gustAt(x: number, z: number) {
    return sampleWindGust(x, z, frameElapsed, sharedWindFrame.macro);
  },
};

/**
 * Updates the shared wind uniform once per frame and returns the WindFrame handle for scenes. The handle is
 * shared and reflects the latest call, so read it during the frame rather than keeping old values around.
 */
export function updateGlobalWind(elapsed: number, breath?: BreathState): WindFrame {
  const macro = macroWindWave(elapsed, breath);
  windUniforms.uMacroGust.value = macro;
  frameElapsed = elapsed;
  sharedWindFrame.macro = macro;
  return sharedWindFrame;
}
