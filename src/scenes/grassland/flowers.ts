import * as THREE from 'three';
import { FLOWERS } from '../../config';
import { mulberry32 } from '../../core/random';
import { SEASON_SNOW_GLSL, seasonUniforms, type SeasonSurfaceUniforms } from '../../core/season';
import { windUniforms } from '../../core/WindField';
import { createPaintedMaterial } from '../../render/painted';
import { liveLightUniforms } from '../../render/timeOfDay';
import { FRAG_NORMAL, GUST_SCALE, GUST_SPEED, WIND_DIR, WIND_GLSL } from './grass';
import type { HeightFn } from './terrain';

const PATCH_RADIUS = 5;
/** Wind bend relative to grass: flowers sway gently. */
const WIND_AMPLITUDE = 0.35;
const STEM_COLOR = 0x5b8c3a;
/** V6 storybook meadow palette: cream, buttercup gold, rich lavender & violet ribbons, rose, sky blue. */
const PETAL_COLORS = [0xf6f2e6, 0xf3da78, 0xa88be0, 0xc3a8f0, 0xf0a6c0, 0x8fc0ea];

const VERT_PARS = /* glsl */ `
#include <common>
uniform float uAmp;
attribute float aHeadK;
varying vec3 vFlowerWorldPos;
${WIND_GLSL}
#ifdef FLOWER_SEASON
uniform float uFlowerDensity;
${SEASON_SNOW_GLSL}
#endif
`;

// Same world-space wind as the grass, mapped back into instance space; instances are uniformly scaled.
// Head vertices grow around the stem top by aHeadK (per instance, so head radius is independent of stem height).
const VERT_BEGIN = /* glsl */ `
vec3 transformed = vec3( position );
vFlowerWorldPos = vec3( 0.0 );
#ifdef FLOWER_HEAD
transformed = vec3( 0.0, 1.0, 0.0 ) + ( position - vec3( 0.0, 1.0, 0.0 ) ) * aHeadK;
#endif
#ifdef USE_INSTANCING
{
  vec3 base = instanceMatrix[ 3 ].xyz;
  mat3 im = mat3( instanceMatrix );
  #ifdef FLOWER_SEASON
  // L6: fewer flowers as the year turns (the same ones go for stem and head) and none under snow.
  float keep = step( seasonHash( base.xz * 1.37 + 0.5 ), uFlowerDensity ) * ( 1.0 - seasonSnowMask( base.xz ) );
  transformed *= keep;
  #endif
  float h = length( im[ 1 ] );
  float t = clamp( transformed.y, 0.0, 1.0 );
  vec2 d = uWindDir * windBend( base ) * uAmp * h * t * t;
  vec3 windW = vec3( d.x, -0.5 * dot( d, d ) / max( h, 1e-3 ), d.y );
  transformed += inverse( im ) * windW;
  vFlowerWorldPos = base + im * transformed;
}
#endif
`;

const HEAD_FRAG_PARS = /* glsl */ `
#include <common>
uniform vec3 uLiveSunDir;
uniform vec3 uLiveSunColor;
varying vec3 vFlowerWorldPos;
`;

const HEAD_FRAG_COLOR = /* glsl */ `
#include <color_fragment>
// V2: sunlit petal translucency when looking back toward the sun.
vec3 flView = normalize( cameraPosition - vFlowerWorldPos );
float petalBack = pow( max( dot( -flView, uLiveSunDir ), 0.0 ), 3.0 ) * max( uLiveSunDir.y * 2.0, 0.0 );
diffuseColor.rgb += uLiveSunColor * ( petalBack * 0.25 );
`;

/** L6 seasonal petal / stem tint: spring pastels, autumn seed heads, rusty stems. */
const SEASON_FRAG_PARS = /* glsl */ `
uniform vec3 uSeasonTint;
uniform float uSeasonMix;
`;
const SEASON_FRAG_COLOR = /* glsl */ `
diffuseColor.rgb = mix( diffuseColor.rgb, uSeasonTint, uSeasonMix );
`;

function createFlowerMaterial(
  color: THREE.ColorRepresentation,
  uniforms: Record<string, THREE.IUniform>,
  head = false,
  season: SeasonSurfaceUniforms | null = null,
): THREE.MeshToonMaterial {
  const seasonal = season !== null;
  const mat = createPaintedMaterial({ color, side: THREE.DoubleSide });
  const painted = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    painted.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    if (season) {
      const u = season;
      Object.assign(shader.uniforms, {
        uFlowerDensity: u.uFlowerDensity,
        uSnowCover: u.uSnowCover,
        uSeasonTint: head ? u.uPetalTint : u.uStemTint,
        uSeasonMix: head ? u.uPetalMix : u.uStemMix,
      });
    }
    const defines = (head ? '#define FLOWER_HEAD\n' : '') + (seasonal ? '#define FLOWER_SEASON\n' : '');
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', defines + VERT_PARS)
      .replace('#include <begin_vertex>', VERT_BEGIN);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', FRAG_NORMAL);
    const seasonColor = seasonal ? SEASON_FRAG_COLOR : '';
    if (head) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', HEAD_FRAG_PARS + (seasonal ? SEASON_FRAG_PARS : ''))
        .replace('#include <color_fragment>', HEAD_FRAG_COLOR + seasonColor);
    } else if (seasonal) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + SEASON_FRAG_PARS)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + seasonColor);
    }
  };
  const key = (head ? 'painted-flower-head' : 'painted-flower') + (seasonal ? '-season' : '');
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** Unit-tall tapered stem strip (3 rows so it can bend); normals up. */
function createStemGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const [y, hw] of [[0, 0.014], [0.5, 0.012], [1, 0.009]]) pos.push(-hw, y, 0, hw, y, 0);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 1, 0]).flat(), 3));
  geo.setIndex([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4]);
  return geo;
}

/** Two crossed hexagonal petal discs centred at y = 1 (the stem top); normals up. */
function createHeadGeometry(): THREE.BufferGeometry {
  const r = 1; // unit radius; scaled per instance by aHeadK
  const pos: number[] = [];
  const idx: number[] = [];
  for (const plane of [0, 1]) {
    const c = pos.length / 3;
    pos.push(0, 1, 0);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const u = Math.cos(a) * r;
      const v = 1 + Math.sin(a) * r * 0.8;
      pos.push(plane === 0 ? u : 0, v, plane === 0 ? 0 : u);
    }
    for (let k = 0; k < 6; k++) idx.push(c, c + 1 + k, c + 1 + ((k + 1) % 6));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: pos.length / 3 }, () => [0, 1, 0]).flat(), 3));
  geo.setIndex(idx);
  return geo;
}

export interface Flowers {
  group: THREE.Group;
  update(elapsed: number): void;
  dispose(): void;
}

/**
 * A flower patch: its centre, and optionally its radius (default PATCH_RADIUS) and flower count (default: random in
 * FLOWERS.perPatchMin..Max, as for the grassland's patches).
 */
export interface FlowerPatch {
  x: number;
  z: number;
  radius?: number;
  count?: number;
}

/**
 * Flower patches around the given centres: one InstancedMesh for stems and one for heads, shared by all patches.
 * `seasonal` lets the L6 season thin, tint and hide them: true reads the grassland's season, or pass a world's own
 * uniform set (createSeasonSurfaceUniforms).
 */
export function createFlowers(
  heightAt: HeightFn,
  centers: FlowerPatch[],
  seed: number,
  opts: { seasonal?: boolean | SeasonSurfaceUniforms } = {},
): Flowers {
  const rand = mulberry32(seed);
  const uniforms = {
    uTime: { value: 0 },
    uWindDir: { value: WIND_DIR },
    uGustSpeed: { value: GUST_SPEED },
    uGustScale: { value: GUST_SCALE },
    uMacroGust: windUniforms.uMacroGust,
    uLiveSunDir: liveLightUniforms.uLiveSunDir,
    uLiveSunColor: liveLightUniforms.uLiveSunColor,
    uAmp: { value: WIND_AMPLITUDE },
  };
  const stemGeo = createStemGeometry();
  const headGeo = createHeadGeometry();
  const season = opts.seasonal === true ? seasonUniforms : opts.seasonal || null;
  const stemMat = createFlowerMaterial(STEM_COLOR, uniforms, false, season);
  const headMat = createFlowerMaterial(0xffffff, uniforms, true, season);

  let max = 0;
  for (const c of centers) max += c.count ?? FLOWERS.perPatchMax;
  const stems = new THREE.InstancedMesh(stemGeo, stemMat, max);
  const heads = new THREE.InstancedMesh(headGeo, headMat, max);
  heads.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  const headK = new Float32Array(max);
  heads.geometry.setAttribute('aHeadK', new THREE.InstancedBufferAttribute(headK, 1));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  let n = 0;
  for (const c of centers) {
    const count = c.count ?? FLOWERS.perPatchMin + Math.floor(rand() * (FLOWERS.perPatchMax - FLOWERS.perPatchMin + 1));
    const patchRadius = c.radius ?? PATCH_RADIUS;
    // Each patch is mostly one colour with a few strays.
    const main = Math.floor(rand() * PETAL_COLORS.length);
    for (let k = 0; k < count; k++) {
      const r = patchRadius * Math.sqrt(rand());
      const a = rand() * Math.PI * 2;
      const x = c.x + Math.cos(a) * r;
      const z = c.z + Math.sin(a) * r;
      const s = FLOWERS.stemMin + (FLOWERS.stemMax - FLOWERS.stemMin) * rand();
      headK[n] = (FLOWERS.headMin + (FLOWERS.headMax - FLOWERS.headMin) * rand()) / s;
      q.setFromAxisAngle(up, rand() * Math.PI * 2);
      m.compose(new THREE.Vector3(x, heightAt(x, z) - 0.02, z), q, new THREE.Vector3(s, s, s));
      stems.setMatrixAt(n, m);
      heads.setMatrixAt(n, m);
      const pick = rand() < 0.8 ? main : Math.floor(rand() * PETAL_COLORS.length);
      const v = 0.92 + 0.16 * rand();
      heads.setColorAt(n, color.set(PETAL_COLORS[pick]).multiplyScalar(v));
      n++;
    }
  }
  stems.count = n;
  heads.count = n;
  for (const mesh of [stems, heads]) {
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    // Pad for wind lean.
    mesh.boundingSphere!.radius += 1;
  }
  const group = new THREE.Group();
  group.name = 'flowers';
  group.add(stems, heads);
  return {
    group,
    update(elapsed) {
      uniforms.uTime.value = elapsed;
    },
    dispose() {
      stems.dispose();
      heads.dispose();
      stemGeo.dispose();
      headGeo.dispose();
      stemMat.dispose();
      headMat.dispose();
    },
  };
}
