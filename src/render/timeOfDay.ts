import * as THREE from 'three';

/** Full grassland day-night cycle duration in seconds (20 minutes — calm, unhurried light drift). */
export const DAY_CYCLE_SECONDS = 1200;
/** Starting phase: warm afternoon with low golden slant so the very first view feels rich and inviting. */
export const INITIAL_DAY_PHASE = 0.14;

export interface TimeOfDaySample {
  horizon: THREE.Color;
  zenith: THREE.Color;
  sunGlow: THREE.Color;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  stars: number;
  cirrus: number;
  cloudTint: THREE.Color;
  mountainNear: THREE.Color;
  mountainFar: THREE.Color;
  shaftOpacity: number;
  cloudShadowMul: number;
}

interface Keyframe {
  t: number;
  horizon: number;
  zenith: number;
  sunGlow: number;
  sunDir: [number, number, number];
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  stars: number;
  cirrus: number;
  cloudTint: number;
  mountainNear: number;
  mountainFar: number;
  shaftOpacity: number;
  cloudShadowMul: number;
}

const KEYFRAMES: readonly Keyframe[] = [
  // 0.00: Clear bright afternoon (matches classic grassland palette)
  {
    t: 0.0,
    horizon: 0xe3d6bd,
    zenith: 0x7fa8d6,
    sunGlow: 0xffe2b0,
    sunDir: [0.76, 0.54, 0.22],
    sunColor: 0xfff2dc,
    sunIntensity: 3.9,
    hemiSky: 0xdbe8ff,
    hemiGround: 0x6b7a52,
    hemiIntensity: 0.62,
    stars: 0,
    cirrus: 0.62,
    cloudTint: 0xffffff,
    mountainNear: 0x6f8d7b,
    mountainFar: 0x8ea7c4,
    shaftOpacity: 0.24,
    cloudShadowMul: 1.0,
  },
  // 0.26: Low golden-hour side-backlight (~20 deg elevation)
  {
    t: 0.26,
    horizon: 0xefc79e,
    zenith: 0x618ec4,
    sunGlow: 0xffd28c,
    sunDir: [0.88, 0.34, -0.32],
    sunColor: 0xffdfa8,
    sunIntensity: 3.6,
    hemiSky: 0xffe3c4,
    hemiGround: 0x726946,
    hemiIntensity: 0.65,
    stars: 0,
    cirrus: 0.72,
    cloudTint: 0xffe8cc,
    mountainNear: 0x6f7c8a,
    mountainFar: 0x9b8ea8,
    shaftOpacity: 0.42,
    cloudShadowMul: 0.9,
  },
  // 0.42: Warm sunset glow
  {
    t: 0.42,
    horizon: 0xe89c7a,
    zenith: 0x455c92,
    sunGlow: 0xffb36c,
    sunDir: [0.72, 0.17, -0.67],
    sunColor: 0xffb87a,
    sunIntensity: 2.5,
    hemiSky: 0xdfb2b8,
    hemiGround: 0x5c4f49,
    hemiIntensity: 0.62,
    stars: 0.12,
    cirrus: 0.78,
    cloudTint: 0xffcbb0,
    mountainNear: 0x5c5b78,
    mountainFar: 0x8a6d8a,
    shaftOpacity: 0.32,
    cloudShadowMul: 0.45,
  },
  // 0.56: Blue hour twilight
  {
    t: 0.56,
    horizon: 0x586894,
    zenith: 0x1d2954,
    sunGlow: 0xb8c4e8,
    sunDir: [0.35, 0.26, -0.9],
    sunColor: 0xaec2f0,
    sunIntensity: 1.25,
    hemiSky: 0x5e72a6,
    hemiGround: 0x2c3645,
    hemiIntensity: 0.52,
    stars: 0.62,
    cirrus: 0.25,
    cloudTint: 0x8ea0c8,
    mountainNear: 0x354364,
    mountainFar: 0x46567d,
    shaftOpacity: 0.04,
    cloudShadowMul: 0.1,
  },
  // 0.73: Quiet starry night
  {
    t: 0.73,
    horizon: 0x263259,
    zenith: 0x0b112d,
    sunGlow: 0xdce4f8,
    sunDir: [-0.42, 0.52, -0.74],
    sunColor: 0xb9ccff,
    sunIntensity: 1.15,
    hemiSky: 0x3b4d80,
    hemiGround: 0x1d2536,
    hemiIntensity: 0.45,
    stars: 1.0,
    cirrus: 0.08,
    cloudTint: 0x5c6d94,
    mountainNear: 0x202b47,
    mountainFar: 0x29375a,
    shaftOpacity: 0.0,
    cloudShadowMul: 0.0,
  },
  // 0.89: Soft rosy morning dawn
  {
    t: 0.89,
    horizon: 0xe8bea6,
    zenith: 0x688ec2,
    sunGlow: 0xffdbb0,
    sunDir: [0.68, 0.28, 0.68],
    sunColor: 0xffe2be,
    sunIntensity: 2.9,
    hemiSky: 0xe6d4dc,
    hemiGround: 0x626b50,
    hemiIntensity: 0.62,
    stars: 0.05,
    cirrus: 0.65,
    cloudTint: 0xffe6d8,
    mountainNear: 0x6a7d8a,
    mountainFar: 0x9ca4bd,
    shaftOpacity: 0.34,
    cloudShadowMul: 0.65,
  },
];

function lerp(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

function smoothCos(u: number): number {
  return 0.5 - 0.5 * Math.cos(Math.min(1, Math.max(0, u)) * Math.PI);
}

const tmpA = new THREE.Color();
const tmpB = new THREE.Color();
const tmpVA = new THREE.Vector3();
const tmpVB = new THREE.Vector3();

function lerpHex(out: THREE.Color, hexA: number, hexB: number, u: number): THREE.Color {
  tmpA.setHex(hexA);
  tmpB.setHex(hexB);
  return out.copy(tmpA).lerp(tmpB, u);
}

export function createTimeSample(): TimeOfDaySample {
  return {
    horizon: new THREE.Color(),
    zenith: new THREE.Color(),
    sunGlow: new THREE.Color(),
    sunDir: new THREE.Vector3(0.76, 0.6, 0.2).normalize(),
    sunColor: new THREE.Color(),
    sunIntensity: 3.9,
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    hemiIntensity: 0.6,
    stars: 0,
    cirrus: 0.62,
    cloudTint: new THREE.Color(0xffffff),
    mountainNear: new THREE.Color(),
    mountainFar: new THREE.Color(),
    shaftOpacity: 0.25,
    cloudShadowMul: 1,
  };
}

/** Samples the cyclic grassland day-night keyframes at normalized phase `t` in [0, 1). */
export function sampleGrasslandTime(t: number, out: TimeOfDaySample = createTimeSample()): TimeOfDaySample {
  const phase = ((t % 1) + 1) % 1;
  let i = KEYFRAMES.length - 1;
  for (let k = 0; k < KEYFRAMES.length; k++) {
    if (KEYFRAMES[k].t <= phase) i = k;
  }
  const j = (i + 1) % KEYFRAMES.length;
  const a = KEYFRAMES[i];
  const b = KEYFRAMES[j];
  const span = j === 0 ? 1 - a.t + b.t : b.t - a.t;
  const local = phase >= a.t ? phase - a.t : 1 - a.t + phase;
  const u = smoothCos(span > 1e-6 ? local / span : 0);

  lerpHex(out.horizon, a.horizon, b.horizon, u);
  lerpHex(out.zenith, a.zenith, b.zenith, u);
  lerpHex(out.sunGlow, a.sunGlow, b.sunGlow, u);
  tmpVA.set(...a.sunDir).normalize();
  tmpVB.set(...b.sunDir).normalize();
  out.sunDir.copy(tmpVA).lerp(tmpVB, u).normalize();
  lerpHex(out.sunColor, a.sunColor, b.sunColor, u);
  out.sunIntensity = lerp(a.sunIntensity, b.sunIntensity, u);
  lerpHex(out.hemiSky, a.hemiSky, b.hemiSky, u);
  lerpHex(out.hemiGround, a.hemiGround, b.hemiGround, u);
  out.hemiIntensity = lerp(a.hemiIntensity, b.hemiIntensity, u);
  out.stars = lerp(a.stars, b.stars, u);
  out.cirrus = lerp(a.cirrus, b.cirrus, u);
  lerpHex(out.cloudTint, a.cloudTint, b.cloudTint, u);
  lerpHex(out.mountainNear, a.mountainNear, b.mountainNear, u);
  lerpHex(out.mountainFar, a.mountainFar, b.mountainFar, u);
  out.shaftOpacity = lerp(a.shaftOpacity, b.shaftOpacity, u);
  out.cloudShadowMul = lerp(a.cloudShadowMul, b.cloudShadowMul, u);
  return out;
}

/**
 * Shared live sun direction uniform read by foliage backlight translucency shaders (V2).
 * Updated each frame by GrasslandScene (or defaults to afternoon sun).
 */
export const liveLightUniforms = {
  uLiveSunDir: { value: new THREE.Vector3(0.76, 0.6, 0.2).normalize() },
  uLiveSunColor: { value: new THREE.Color(0xffe7b8) },
};
