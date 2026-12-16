import * as THREE from 'three';
import { mulberry32 } from '../../../core/random';
import { disposeObject3D } from '../../../render/dispose';

const LIFETIME = 6;
/** Puffs emitted per chimney per second. */
const EMIT_RATE = 2;
/** Quad width in metres at scale 1 (grows to 3x). */
const BASE_SIZE = 1.1;
/** Total rise over a lifetime, metres; the climb decelerates. */
const RISE_TOTAL = 9;
const PEAK_OPACITY = 0.8;
const FADE_IN = 0.1;
const FADE_OUT_START = 0.6;
/** Warm white, slightly transparent. */
const STEAM_COLOR = 0xf3eee4;
/** Output gain: keeps the brightest core (overlaps included) at linear luma <= 0.8, under the 0.85 bloom threshold. */
export const STEAM_TINT_GAIN = 0.92;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

const scaleAt = (t: number): number => 1 + 2 * (1 - (1 - t) * (1 - t));
const opacityAt = (t: number): number => PEAK_OPACITY * Math.min(clamp01(t / FADE_IN), clamp01((1 - t) / (1 - FADE_OUT_START)));
const riseAt = (t: number): number => RISE_TOTAL * (1 - (1 - t) * (1 - t));

/** Pure puff curve: scale 1 -> 3, fade in over the first 10 % of life and out over the last 40 %, rise decelerating. */
export function puffState(age: number, lifetime: number): { scale: number; opacity: number; rise: number } {
  const t = clamp01(age / lifetime);
  return { scale: scaleAt(t), opacity: opacityAt(t), rise: riseAt(t) };
}

export interface Steam {
  object: THREE.Object3D;
  update(dt: number, emitters: THREE.Vector3[], wind: THREE.Vector3): void;
  /** L3: emits an extra cheerful burst of puffs (e.g. a playful "yawn" when the castle finishes docking). */
  burst?(emitters: THREE.Vector3[], wind: THREE.Vector3, count?: number): void;
  dispose(): void;
}

const VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec2 aPuff; // x: opacity, y: per-puff noise seed
varying vec2 vUv;
varying float vOpacity;
varying float vSeed;
void main() {
  // Billboard: instance centre and uniform scale come from instanceMatrix, the quad is expanded in view space.
  vec3 centre = instanceMatrix[3].xyz;
  float size = length(instanceMatrix[0].xyz);
  vec4 mvPosition = viewMatrix * modelMatrix * vec4(centre, 1.0);
  mvPosition.xy += position.xy * size;
  gl_Position = projectionMatrix * mvPosition;
  vUv = position.xy * 2.0;
  vOpacity = aPuff.x;
  vSeed = aPuff.y;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
varying float vOpacity;
varying float vSeed;
#include <common>
#include <fog_pars_fragment>
float hash1(float n) { return fract(sin(n) * 43758.5453); }
// 1-D periodic value noise around the rim angle.
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}
float rimNoise(float a, float seed) {
  float x = a * 1.2732395 + 8.0; // 4 cells per half-turn
  float i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float p = 8.0;
  float i0 = mod(i, p), i1 = mod(i + 1.0, p);
  return mix(hash1(i0 + seed * 17.0), hash1(i1 + seed * 17.0), f);
}
void main() {
  float r = length(vUv);
  float a = atan(vUv.y, vUv.x);
  // Watercolour edge: wobbling radius plus a finer second octave.
  float wob = (rimNoise(a, vSeed) - 0.5) * 0.3 + (rimNoise(a * 2.0 + 1.7, vSeed + 3.1) - 0.5) * 0.12;
  float edge = 0.78 + wob;
  float soft = 1.0 - smoothstep(edge - 0.32, edge, r);
  if (soft <= 0.003) discard;
  // Pigment pooling: slightly denser, darker toward the rim like a wash drying.
  float pool = smoothstep(0.25, edge, r);
  // Low-frequency interior grain, darkening only so the luma cap holds.
  float grain = vnoise(vUv * 2.2 + vSeed * 7.0);
  vec3 col = uColor * (1.0 - 0.07 * pool) * (1.0 - 0.10 * grain);
  gl_FragColor = vec4(col, soft * vOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/**
 * Chimney steam: one InstancedMesh of camera-facing soft watercolour discs in a ring buffer of `maxPuffs`.
 * Puffs live in world space, so they stay behind when the castle walks on. Deterministic for a given seed.
 *
 * frustumCulled is off: instances spread over the world around a moving castle and a stale bounding sphere
 * would pop puffs out; the cost of always submitting one 4-vertex instanced draw is negligible.
 */
export function createSteam(maxPuffs: number, seed: number): Steam {
  const rng = mulberry32(seed);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const aPuff = new THREE.InstancedBufferAttribute(new Float32Array(maxPuffs * 2), 2);
  aPuff.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aPuff', aPuff);

  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: new THREE.Color(STEAM_COLOR).multiplyScalar(STEAM_TINT_GAIN) } }]),
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    fog: true,
  });

  const mesh = new THREE.InstancedMesh(geometry, material, maxPuffs);
  mesh.name = 'steam';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  // Per-puff state (struct of arrays, preallocated).
  const age = new Float32Array(maxPuffs).fill(LIFETIME);
  const px = new Float32Array(maxPuffs), py0 = new Float32Array(maxPuffs), pz = new Float32Array(maxPuffs);
  const riseMul = new Float32Array(maxPuffs).fill(1);
  const accum: number[] = [];
  let head = 0, used = 0;
  const m = new THREE.Matrix4();
  const e = m.elements;
  const interval = 1 / EMIT_RATE;

  function spawn(x: number, y: number, z: number, startAge: number, wx: number, wz: number): void {
    const i = head;
    head = (head + 1) % maxPuffs;
    if (used < maxPuffs) used++;
    age[i] = startAge;
    px[i] = x + wx * startAge + (rng() - 0.5) * 0.5;
    py0[i] = y;
    pz[i] = z + wz * startAge + (rng() - 0.5) * 0.5;
    riseMul[i] = 0.85 + rng() * 0.3;
    aPuff.setY(i, rng() * 10);
  }

  function update(dt: number, emitters: THREE.Vector3[], wind: THREE.Vector3): void {
    // Age and drift existing puffs.
    for (let i = 0; i < used; i++) {
      age[i] += dt;
      px[i] += wind.x * dt;
      pz[i] += wind.z * dt;
    }
    // Emit. Accumulators are per emitter index; the first spawn waits half an interval so chimneys don't sync.
    while (accum.length < emitters.length) accum.push(interval * (accum.length % 2 === 0 ? 1 : 0.5));
    for (let k = 0; k < emitters.length; k++) {
      accum[k] += dt;
      while (accum[k] >= interval) {
        accum[k] -= interval;
        const p = emitters[k];
        // Spawned accum[k] seconds ago: pre-age so a long dt doesn't stack puffs on the chimney.
        spawn(p.x, p.y, p.z, accum[k], wind.x, wind.z);
      }
    }
    // Write instance data. Expired puffs collapse to zero opacity and scale.
    for (let i = 0; i < used; i++) {
      const live = age[i] < LIFETIME;
      const t = live ? age[i] / LIFETIME : 1;
      const size = live ? scaleAt(t) * BASE_SIZE : 0;
      m.identity();
      e[0] = size; e[5] = size; e[10] = size;
      e[12] = px[i]; e[13] = py0[i] + (live ? riseAt(t) * riseMul[i] : 0); e[14] = pz[i];
      mesh.setMatrixAt(i, m);
      aPuff.setX(i, live ? opacityAt(t) : 0);
    }
    mesh.count = used;
    mesh.instanceMatrix.needsUpdate = true;
    aPuff.needsUpdate = true;
  }

  function burst(emitters: THREE.Vector3[], wind: THREE.Vector3, count = 4): void {
    for (let k = 0; k < emitters.length; k++) {
      const p = emitters[k];
      for (let n = 0; n < count; n++) {
        spawn(p.x, p.y, p.z, n * 0.14, wind.x, wind.z);
      }
    }
  }

  return {
    object: mesh,
    update,
    burst,
    dispose() {
      disposeObject3D(mesh);
    },
  };
}
