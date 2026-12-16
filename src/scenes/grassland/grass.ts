import * as THREE from 'three';
import { GRASS } from '../../config';
import { hash2, mulberry32 } from '../../core/random';
import { GLOBAL_GUST_SCALE, GLOBAL_GUST_SPEED, GLOBAL_WIND_DIR, windUniforms } from '../../core/WindField';
import { SEASON_SNOW_GLSL, seasonUniforms } from '../../core/season';
import { comfortUniforms } from '../../core/settings';
import { createPaintedMaterial } from '../../render/painted';
import { liveLightUniforms } from '../../render/timeOfDay';
import type { HeightFn } from './terrain';

const BLADES_PER_CHUNK = GRASS.bladesPerM2 * GRASS.chunkSize * GRASS.chunkSize;
/** Blades shrink to nothing over the outer 20% of nearRadius. */
const FADE_START = GRASS.nearRadius * 0.8;
/**
 * Chunks are reassigned only when the player crosses a chunk border, so the loaded set must cover the
 * fade radius from anywhere in the player's chunk (half a diagonal) for blades anywhere in a chunk
 * (another half diagonal). Blades past nearRadius are scaled to zero in the shader.
 */
export const LOAD_RADIUS = GRASS.nearRadius + GRASS.chunkSize * Math.SQRT2;
const MIN_HEIGHT = 0.5;
const MAX_HEIGHT = 0.9;
/** Bases sink slightly so blades on slopes never float. */
const BASE_SINK = 0.03;
/* Root, tip and gust-wave colours come from the season (src/core/season.ts); summer is 0x2f5e24 / 0xa3c45a. */
/** Wind blows toward +X with a slight +Z drift; gusts roll along +X. */
export const WIND_DIR = GLOBAL_WIND_DIR;
export const GUST_SPEED = GLOBAL_GUST_SPEED;
export const GUST_SCALE = GLOBAL_GUST_SCALE;

/** Keys "i,j" of chunks (cells [i*size, (i+1)*size) x [j*size, (j+1)*size)) whose centre is within radius of (px, pz). */
export function chunksInRadius(px: number, pz: number, radius: number, chunkSize: number): string[] {
  const keys: string[] = [];
  const i0 = Math.floor((px - radius) / chunkSize);
  const i1 = Math.floor((px + radius) / chunkSize);
  const j0 = Math.floor((pz - radius) / chunkSize);
  const j1 = Math.floor((pz + radius) / chunkSize);
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      if (Math.hypot((i + 0.5) * chunkSize - px, (j + 0.5) * chunkSize - pz) <= radius) keys.push(`${i},${j}`);
    }
  }
  return keys;
}

export interface BladeTransforms {
  /** count column-major 4x4 matrices: yaw about +Y, width scale on X/Z, height scale on Y, base on the terrain. */
  matrices: Float32Array;
  /** count RGB tints near 1 (brightness and a yellow/blue hue nudge). */
  colors: Float32Array;
  minY: number;
  maxY: number;
}

/** Deterministic blade placement for chunk (i, j): seeded by hash2(i, j, seed), so a chunk never changes. */
export function bladeTransformsForChunk(
  i: number,
  j: number,
  seed: number,
  count: number,
  heightAt: HeightFn,
  out?: { matrices: Float32Array; colors: Float32Array },
): BladeTransforms {
  const matrices = out?.matrices ?? new Float32Array(count * 16);
  const colors = out?.colors ?? new Float32Array(count * 3);
  const rng = mulberry32(hash2(i, j, seed));
  const size = GRASS.chunkSize;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let n = 0; n < count; n++) {
    const x = (i + rng()) * size;
    const z = (j + rng()) * size;
    const y = heightAt(x, z) - BASE_SINK;
    const h = MIN_HEIGHT + (MAX_HEIGHT - MIN_HEIGHT) * rng();
    const w = 0.8 + 0.4 * rng();
    const yaw = rng() * Math.PI * 2;
    const c = Math.cos(yaw) * w;
    const s = Math.sin(yaw) * w;
    const m = n * 16;
    matrices[m] = c; matrices[m + 1] = 0; matrices[m + 2] = -s; matrices[m + 3] = 0;
    matrices[m + 4] = 0; matrices[m + 5] = h; matrices[m + 6] = 0; matrices[m + 7] = 0;
    matrices[m + 8] = s; matrices[m + 9] = 0; matrices[m + 10] = c; matrices[m + 11] = 0;
    matrices[m + 12] = x; matrices[m + 13] = y; matrices[m + 14] = z; matrices[m + 15] = 1;
    const v = 0.85 + 0.3 * rng();
    const hue = (rng() - 0.5) * 0.3;
    colors[n * 3] = v * (1 + hue);
    colors[n * 3 + 1] = v;
    colors[n * 3 + 2] = v * (1 - hue);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { matrices, colors, minY, maxY };
}

/**
 * Seven-vertex tapered strip, 1 unit tall (position.y doubles as the 0-1 blade parameter), leaning
 * slightly forward. Normals point straight up so blades shade like the ground they grow from.
 */
function createBladeGeometry(): THREE.BufferGeometry {
  const rows = [
    [0, 0.035],
    [0.3, 0.03],
    [0.62, 0.02],
  ];
  const pos: number[] = [];
  for (const [y, hw] of rows) pos.push(-hw, y, 0.1 * y * y, hw, y, 0.1 * y * y);
  pos.push(0, 1, 0.1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 7 }, () => [0, 1, 0]).flat(), 3));
  geo.setIndex([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4, 4, 5, 6]);
  return geo;
}

/**
 * Shared wind GLSL (grass and flowers): uniforms, value noise and windBend(base), the tip offset per
 * metre of height at world position `base` (steady lean + two sines + a scrolling gust).
 */
export const WIND_GLSL = /* glsl */ `
uniform float uTime;
uniform vec2 uWindDir;
uniform float uGustSpeed;
uniform float uGustScale;
uniform float uMacroGust;
float grassHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float grassNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( grassHash( i ), grassHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( grassHash( i + vec2( 0.0, 1.0 ) ), grassHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float windGustAt( vec3 base ) {
  vec2 gp = ( base.xz - vec2( uTime * uGustSpeed, 0.0 ) ) * uGustScale;
  float local = smoothstep( 0.35, 0.8, 0.65 * grassNoise( gp ) + 0.35 * grassNoise( gp * 2.3 + 5.0 ) );
  return clamp( local * ( 0.65 + 0.55 * uMacroGust ) + uMacroGust * 0.2, 0.0, 1.0 );
}
float windBend( vec3 base ) {
  float sway = 0.6 * sin( uTime * 1.8 + base.x * 0.35 + base.z * 0.2 )
             + 0.4 * sin( uTime * 3.1 + base.x * 0.13 - base.z * 0.47 );
  float gust = windGustAt( base );
  return 0.08 + 0.1 * sway + 0.48 * gust;
}
`;

/** JS twin of grassHash/grassNoise in WIND_GLSL (same formula; GPU float precision differs, so same rhythm, not same phase). */
function grassNoiseJs(x: number, z: number): number {
  const hash = (a: number, b: number) => {
    const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz) + (hash(ix + 1, iz) - hash(ix, iz)) * fx;
  const b = hash(ix, iz + 1) + (hash(ix + 1, iz + 1) - hash(ix, iz + 1)) * fx;
  return a + (b - a) * fz;
}

/** The scrolling gust of windBend() at world (x, z) and time t, in [0, 1]: drives the grassland wind sound. */
export function gustAt(x: number, z: number, t: number): number {
  const gx = (x - t * GUST_SPEED) * GUST_SCALE;
  const gz = z * GUST_SCALE;
  const n = 0.65 * grassNoiseJs(gx, gz) + 0.35 * grassNoiseJs(gx * 2.3 + 5, gz * 2.3 + 5);
  const u = Math.min(1, Math.max(0, (n - 0.35) / (0.8 - 0.35)));
  return u * u * (3 - 2 * u);
}

const VERT_PARS = /* glsl */ `
#include <common>
uniform vec2 uPlayer;
uniform float uFadeStart;
uniform float uFadeEnd;
uniform float uMotionScale;
uniform float uGrassHeight;
varying float vBladeT;
varying float vGustWave;
varying float vSnow;
varying vec3 vGrassWorldPos;
${WIND_GLSL}
${SEASON_SNOW_GLSL}
`;

// Wind is computed in world space from the blade base and mapped back into instance space, so the
// later instancing, shadow-coordinate and fog chunks all see the same bent blade.
// L5: blades within 1.35 m of the player gently part away from their feet and spring back as they pass.
const VERT_BEGIN = /* glsl */ `
vec3 transformed = vec3( position );
vBladeT = position.y;
vGustWave = 0.0;
vSnow = 0.0;
vGrassWorldPos = vec3( 0.0 );
#ifdef USE_INSTANCING
{
  vec3 base = instanceMatrix[ 3 ].xyz;
  mat3 im = mat3( instanceMatrix );
  // L6: the season sets the sward's height; where snow lies only short stubble pokes through.
  vSnow = seasonSnowMask( base.xz );
  float hScale = uGrassHeight * mix( 1.0, 0.12, vSnow );
  transformed.y *= hScale;
  float bladeH = length( im[ 1 ] ) * hScale;
  // Tip offset per metre of blade; the bend grows with the square of the height along the blade.
  vGustWave = windGustAt( base );
  float bend = windBend( base ) * uMotionScale;
  vec2 d = uWindDir * bend * bladeH * position.y * position.y;
  // L5: gentle parting around the player's footsteps
  vec2 fromPlayer = base.xz - uPlayer;
  float pDist = length( fromPlayer );
  float part = 1.0 - smoothstep( 0.25, 1.35, pDist );
  vec2 pushDir = pDist > 0.001 ? fromPlayer / pDist : uWindDir;
  d += pushDir * ( part * 0.58 * bladeH * position.y );
  // Drop the tip as it leans so the blade keeps roughly its length.
  vec3 windW = vec3( d.x, -0.5 * dot( d, d ) / max( bladeH, 1e-3 ), d.y );
  transformed += inverse( im ) * windW;
  float fadeK = 1.0 - smoothstep( uFadeStart, uFadeEnd, pDist );
  transformed *= fadeK;
  vGrassWorldPos = base + im * transformed;
}
#endif
`;

const FRAG_PARS = /* glsl */ `
#include <common>
uniform vec3 uRootColor;
uniform vec3 uTipColor;
uniform vec3 uWaveColor;
uniform float uWaveAmount;
uniform vec3 uLiveSunDir;
uniform vec3 uLiveSunColor;
varying float vBladeT;
varying float vGustWave;
varying float vSnow;
varying vec3 vGrassWorldPos;
`;

const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
// V6: gusts sweep sunlight across the bent grass tips (golden in summer, a wheat sea in autumn).
vec3 waveTip = mix( uTipColor, uWaveColor, vGustWave * uWaveAmount );
// L6: frosted stubble where it stands in snow.
waveTip = mix( waveTip, vec3( 0.42, 0.42, 0.4 ), vSnow * 0.6 );
diffuseColor.rgb *= mix( uRootColor, waveTip, vBladeT );
// V2: warm sunlit backlight translucency on grass tips when looking toward the low sun.
vec3 grassView = normalize( cameraPosition - vGrassWorldPos );
float backLit = pow( max( dot( -grassView, uLiveSunDir ), 0.0 ), 3.0 ) * max( uLiveSunDir.y * 2.2, 0.0 );
diffuseColor.rgb += uLiveSunColor * ( backLit * 0.28 * vBladeT * vBladeT );
`;

// Double-sided blades keep their up-facing normal on both faces instead of flipping it.
export const FRAG_NORMAL = /* glsl */ `
#include <normal_fragment_begin>
normal = normalize( vNormal );
nonPerturbedNormal = normal;
`;

/**
 * Painted (toon ramp, shadow tint, paper grain, fog, shadow receiving) material with a wind vertex
 * patch and a root-to-tip colour gradient.
 */
function createGrassMaterial(uniforms: Record<string, THREE.IUniform>): THREE.MeshToonMaterial {
  const mat = createPaintedMaterial({ side: THREE.DoubleSide });
  const painted = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    painted.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERT_PARS)
      .replace('#include <begin_vertex>', VERT_BEGIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAG_PARS)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <normal_fragment_begin>', FRAG_NORMAL);
  };
  mat.customProgramCacheKey = () => 'painted-grass';
  return mat;
}

export interface GrassField {
  object: THREE.Object3D;
  /** Per frame: wind time and player position; queues chunk changes and fills at most GRASS.fillsPerFrame. */
  update(elapsed: number, playerPos: THREE.Vector3): void;
  /** Synchronously fills the whole chunk set around playerPos (call while loading). */
  prefill(playerPos: THREE.Vector3): void;
  /** Keys of filled chunks currently in the scene graph. */
  activeKeys(): string[];
  /** Chunks in range still waiting to be filled. */
  pendingCount(): number;
  dispose(): void;
}

/**
 * Chunked instanced grass around the player: one pooled InstancedMesh per chunk sharing one geometry
 * and material. The chunk set changes only when the player's chunk changes; arriving chunks are
 * filled a few per frame (they start beyond the fade radius, so the delay is invisible). Wind runs on the GPU.
 */
export function createGrassField(opts: { heightAt: HeightFn; seed: number }): GrassField {
  const uniforms = {
    uTime: { value: 0 },
    uPlayer: { value: new THREE.Vector2() },
    uFadeStart: { value: FADE_START },
    uFadeEnd: { value: GRASS.nearRadius },
    uWindDir: { value: WIND_DIR },
    uGustSpeed: { value: GUST_SPEED },
    uGustScale: { value: GUST_SCALE },
    uMacroGust: windUniforms.uMacroGust,
    uMotionScale: comfortUniforms.uMotionScale,
    uLiveSunDir: liveLightUniforms.uLiveSunDir,
    uLiveSunColor: liveLightUniforms.uLiveSunColor,
    uRootColor: seasonUniforms.uGrassRoot,
    uTipColor: seasonUniforms.uGrassTip,
    uWaveColor: seasonUniforms.uGrassWave,
    uWaveAmount: seasonUniforms.uGrassWaveAmount,
    uGrassHeight: seasonUniforms.uGrassHeight,
    uSnowCover: seasonUniforms.uSnowCover,
  };
  const geometry = createBladeGeometry();
  const material = createGrassMaterial(uniforms);
  const group = new THREE.Group();
  group.name = 'grass';
  const active = new Map<string, THREE.InstancedMesh>();
  /** Insertion-ordered keys waiting for a fill. */
  const pending = new Set<string>();
  const pool: THREE.InstancedMesh[] = [];
  let lastI = NaN;
  let lastJ = NaN;

  function createChunkMesh(): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, BLADES_PER_CHUNK);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BLADES_PER_CHUNK * 3), 3);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.boundingSphere = new THREE.Sphere();
    return mesh;
  }

  function assign(mesh: THREE.InstancedMesh, key: string): void {
    const [i, j] = key.split(',').map(Number);
    const colors = mesh.instanceColor as THREE.InstancedBufferAttribute;
    const { minY, maxY } = bladeTransformsForChunk(i, j, opts.seed, BLADES_PER_CHUNK, opts.heightAt, {
      matrices: mesh.instanceMatrix.array as Float32Array,
      colors: colors.array as Float32Array,
    });
    mesh.instanceMatrix.needsUpdate = true;
    colors.needsUpdate = true;
    // Bounds for frustum culling, padded for blade height and wind lean.
    const half = GRASS.chunkSize / 2;
    (mesh.boundingSphere as THREE.Sphere).set(
      new THREE.Vector3((i + 0.5) * GRASS.chunkSize, (minY + maxY) / 2, (j + 0.5) * GRASS.chunkSize),
      Math.hypot(half * Math.SQRT2 + MAX_HEIGHT, (maxY - minY) / 2 + MAX_HEIGHT),
    );
  }

  /** Recomputes the wanted set when the player's chunk changes: releases departing chunks, queues arriving ones. */
  function refresh(playerPos: THREE.Vector3): void {
    const ci = Math.floor(playerPos.x / GRASS.chunkSize);
    const cj = Math.floor(playerPos.z / GRASS.chunkSize);
    if (ci === lastI && cj === lastJ) return;
    lastI = ci;
    lastJ = cj;
    const wanted = new Set(
      chunksInRadius((ci + 0.5) * GRASS.chunkSize, (cj + 0.5) * GRASS.chunkSize, LOAD_RADIUS, GRASS.chunkSize),
    );
    for (const [key, mesh] of active) {
      if (wanted.has(key)) continue;
      group.remove(mesh);
      pool.push(mesh);
      active.delete(key);
    }
    for (const key of pending) if (!wanted.has(key)) pending.delete(key);
    for (const key of wanted) if (!active.has(key)) pending.add(key);
  }

  function fillPending(limit: number): void {
    let filled = 0;
    for (const key of pending) {
      if (filled >= limit) break;
      pending.delete(key);
      const mesh = pool.pop() ?? createChunkMesh();
      assign(mesh, key);
      group.add(mesh);
      active.set(key, mesh);
      filled++;
    }
  }

  return {
    object: group,
    update(elapsed, playerPos) {
      uniforms.uTime.value = elapsed;
      uniforms.uPlayer.value.set(playerPos.x, playerPos.z);
      refresh(playerPos);
      fillPending(GRASS.fillsPerFrame);
    },
    prefill(playerPos) {
      uniforms.uPlayer.value.set(playerPos.x, playerPos.z);
      refresh(playerPos);
      fillPending(Infinity);
    },
    activeKeys: () => [...active.keys()],
    pendingCount: () => pending.size,
    dispose() {
      for (const mesh of [...active.values(), ...pool]) {
        group.remove(mesh);
        mesh.dispose();
      }
      active.clear();
      pending.clear();
      pool.length = 0;
      geometry.dispose();
      material.dispose();
    },
  };
}
