import * as THREE from 'three';
import { SEASON_SNOW_GLSL, seasonUniforms, type SeasonSurfaceUniforms } from '../core/season';
import { createPaintedMaterial } from './painted';

/**
 * L6 seasonal variants of the painted material. Each world passes its own uniform set (the grassland's is the
 * default), so a season change needs no recompile and one world's autumn never leaks into another's.
 * - 'ground': terrain; ground takes the season's tint (green ground only, where uGroundGreenOnly is set) and snow
 *   lies in soft patches on the flats.
 * - 'foliage': trees, shrubs, reeds and rocks; green leaves turn (fresh, blossoming, ochre and rust, dark winter
 *   green) and snow settles on up-facing surfaces. Non-green colours (bark, stone) only ever get the snow.
 * - 'evergreen': pines, hedges and cypresses: winter's darker green and its snow, never autumn colour or blossom.
 * - 'snowcap': roofs, walls, quays and decks: only snow on whatever faces the sky.
 */
export type SeasonalSurface = 'ground' | 'foliage' | 'evergreen' | 'snowcap';

const GROUND = /* glsl */ `
#include <color_fragment>
{
  // An outer rim painted as atmospheric distance keeps most of its colour (the grassland's; elsewhere none).
  float seasonRim = smoothstep( uSeasonRim.x, uSeasonRim.y, length( vPaintedWorldXZ ) );
  vec3 seasonGround = diffuseColor.rgb * uGroundMul;
  // Turn toward the season's ground colour but keep the painted light and dark variation.
  float seasonLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  float tintLum = max( dot( uGroundTint, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-3 );
  float seasonGreen = mix( 1.0, smoothstep( 0.0, 0.05, diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) ), uGroundGreenOnly );
  seasonGround = mix( seasonGround, uGroundTint * clamp( seasonLum / tintLum, 0.6, 1.5 ), uGroundTintMix * seasonGreen );
  diffuseColor.rgb = mix( seasonGround, diffuseColor.rgb, seasonRim * 0.8 );
  float seasonSnow = seasonSnowMask( vPaintedWorldXZ ) * smoothstep( 0.5, 0.8, vPaintedWorldNY ) * ( 1.0 - seasonRim * 0.5 );
  diffuseColor.rgb = mix( diffuseColor.rgb, SEASON_SNOW, seasonSnow );
}
`;

const FOLIAGE = /* glsl */ `
#include <color_fragment>
{
  vec3 sBase = diffuseColor.rgb;
#ifndef SEASON_SNOW_ONLY
  float sLeafy = smoothstep( 0.0, 0.06, sBase.g - max( sBase.r, sBase.b ) );
  vec3 sLeaf = mix( sBase, sBase * uFoliageMul, uFoliageMix );
#ifndef SEASON_EVERGREEN
  float sLum = dot( sBase, vec3( 0.2126, 0.7152, 0.0722 ) );
  // Autumn: neighbouring canopies drift between ochre, orange and rust (low-frequency, so a tree reads as one tone).
  float sHue = seasonNoise( vPaintedWorldXZ * 0.14 + 2.3 );
  vec3 sAutumn = mix( vec3( 0.62, 0.26, 0.05 ), vec3( 0.52, 0.12, 0.05 ), smoothstep( 0.5, 0.8, sHue ) );
  sAutumn = mix( sAutumn, vec3( 0.64, 0.45, 0.08 ), smoothstep( 0.45, 0.2, sHue ) );
  sAutumn *= clamp( sLum / 0.25, 0.5, 1.6 ) * 0.8;
  sLeaf = mix( sLeaf, sAutumn, uAutumnLeaves );
  // Spring: pale blossom flecks through the canopy.
  // Sampled on a slanted plane through world space so vertical faces get dots too, not long streaks.
  vec2 sBloomP = vec2( vPaintedWorldXZ.x + vPaintedWorldY * 0.83, vPaintedWorldXZ.y - vPaintedWorldY * 0.61 ) * 6.0;
  float sBloom = smoothstep( 0.8, 0.88, seasonNoise( sBloomP ) ) * uBlossom;
  sLeaf = mix( sLeaf, vec3( 0.88, 0.48, 0.58 ), sBloom * 0.85 );
#endif
  sBase = mix( sBase, sLeaf, sLeafy );
#endif
  // Winter: snow settles on whatever faces the sky, and stays there even where the ground is only half white.
#ifdef SEASON_LOCAL_NOISE
  vec2 sSnowXZ = vSeasonLocalXZ;
#else
  vec2 sSnowXZ = vPaintedWorldXZ;
#endif
  float sTop = smoothstep( SEASON_SLOPE_LO, SEASON_SLOPE_HI, vPaintedWorldNY ) * smoothstep( 0.25, 0.55, seasonNoise( sSnowXZ * 1.3 ) + 0.2 );
  sBase = mix( sBase, SEASON_SNOW, sTop * smoothstep( 0.0, 0.55, uSnowCover ) * 0.92 );
  diffuseColor.rgb = sBase;
}
`;

const DECLS = /* glsl */ `
uniform vec3 uGroundMul;
uniform vec3 uGroundTint;
uniform float uGroundTintMix;
uniform float uGroundGreenOnly;
uniform vec2 uSeasonRim;
uniform vec3 uFoliageMul;
uniform float uFoliageMix;
uniform float uAutumnLeaves;
uniform float uBlossom;
${SEASON_SNOW_GLSL}
`;

const DEFINES: Record<SeasonalSurface, string> = {
  ground: '',
  foliage: '',
  evergreen: '#define SEASON_EVERGREEN\n',
  snowcap: '#define SEASON_SNOW_ONLY\n',
};

export function createSeasonalPaintedMaterial(
  surface: SeasonalSurface,
  opts: Parameters<typeof createPaintedMaterial>[0] = {},
  uniforms: SeasonSurfaceUniforms = seasonUniforms,
  extra: {
    /**
     * Patch the snow by the mesh's own coordinates instead of the world's, for something that moves (the walking
     * castle), so its roof snow rides along with it rather than sliding across.
     */
    localNoise?: boolean;
    /**
     * Upward-normal range over which snow settles, [none, full]; default [0.3, 0.75]. Lower it for steep storybook
     * roofs (the castle's spires) that would otherwise stay bare under a full winter.
     */
    snowSlope?: readonly [number, number];
  } = {},
): THREE.MeshToonMaterial {
  const mat = createPaintedMaterial(opts);
  const painted = mat.onBeforeCompile;
  const local = extra.localNoise === true;
  const slope = extra.snowSlope ?? [0.3, 0.75];
  const slopeKey = extra.snowSlope ? `-s${slope[0]}_${slope[1]}` : '';
  mat.onBeforeCompile = (shader, renderer) => {
    painted.call(mat, shader, renderer);
    if (local) {
      shader.vertexShader = shader.vertexShader
        .replace('varying float vPaintedWorldNY;', 'varying float vPaintedWorldNY;\nvarying vec2 vSeasonLocalXZ;')
        .replace('vPaintedWorldXZ = paintedWp.xz;', 'vPaintedWorldXZ = paintedWp.xz;\n  vSeasonLocalXZ = transformed.xz;');
    }
    const u = uniforms;
    Object.assign(shader.uniforms, {
      uGroundMul: u.uGroundMul,
      uGroundTint: u.uGroundTint,
      uGroundTintMix: u.uGroundTintMix,
      uGroundGreenOnly: u.uGroundGreenOnly,
      uSeasonRim: u.uSeasonRim,
      uFoliageMul: u.uFoliageMul,
      uFoliageMix: u.uFoliageMix,
      uAutumnLeaves: u.uAutumnLeaves,
      uBlossom: u.uBlossom,
      uSnowCover: u.uSnowCover,
    });
    const localDecl = (local ? '#define SEASON_LOCAL_NOISE\nvarying vec2 vSeasonLocalXZ;\n' : '')
      + `#define SEASON_SLOPE_LO ${slope[0].toFixed(3)}\n#define SEASON_SLOPE_HI ${slope[1].toFixed(3)}\n`;
    shader.fragmentShader = shader.fragmentShader
      .replace('varying float vPaintedWorldNY;', `varying float vPaintedWorldNY;\n${DEFINES[surface]}${localDecl}${DECLS}`)
      .replace('#include <color_fragment>', surface === 'ground' ? GROUND : FOLIAGE);
  };
  mat.customProgramCacheKey = () => `painted-season-${surface}${local ? '-local' : ''}${slopeKey}`;
  return mat;
}

/**
 * Swaps every plain painted material under `root` (as PieceCollector.build and buildHeightMesh make them) for the
 * seasonal `surface` variant reading `uniforms`. Outlines and other materials are left alone. Returns `root`.
 */
export function seasonalize<T extends THREE.Object3D>(root: T, surface: SeasonalSurface, uniforms: SeasonSurfaceUniforms): T {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const old = mesh.material as THREE.MeshToonMaterial;
    if (!old.isMeshToonMaterial || old.customProgramCacheKey() !== 'painted') return;
    mesh.material = createSeasonalPaintedMaterial(
      surface,
      { color: old.color, vertexColors: old.vertexColors, side: old.side, map: old.map ?? undefined },
      uniforms,
    );
    old.dispose();
  });
  return root;
}
