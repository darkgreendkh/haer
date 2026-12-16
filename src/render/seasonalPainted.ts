import type * as THREE from 'three';
import { SEASON_SNOW_GLSL, seasonUniforms } from '../core/season';
import { createPaintedMaterial } from './painted';

/**
 * L6 seasonal variants of the painted material, for the grassland only (the other worlds keep their own season).
 * - 'ground': the terrain; bare ground takes the season's tint and snow lies in soft patches on the flats.
 * - 'foliage': trees and rocks; green leaves turn (fresh, blossoming, ochre and rust, dark winter green) and snow
 *   settles on up-facing surfaces. Non-green colours (bark, stone) only ever get the snow.
 * Everything reads seasonUniforms, so a season change needs no recompile.
 */
export type SeasonalSurface = 'ground' | 'foliage';

const GROUND = /* glsl */ `
#include <color_fragment>
{
  // The outer rim is painted as atmospheric distance: keep most of its blue.
  float seasonRim = smoothstep( 190.0, 355.0, length( vPaintedWorldXZ ) );
  vec3 seasonGround = diffuseColor.rgb * uGroundMul;
  // Turn toward the season's ground colour but keep the painted light and dark variation.
  float seasonLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  float tintLum = max( dot( uGroundTint, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-3 );
  seasonGround = mix( seasonGround, uGroundTint * clamp( seasonLum / tintLum, 0.6, 1.5 ), uGroundTintMix );
  diffuseColor.rgb = mix( seasonGround, diffuseColor.rgb, seasonRim * 0.8 );
  float seasonSnow = seasonSnowMask( vPaintedWorldXZ ) * smoothstep( 0.5, 0.8, vPaintedWorldNY ) * ( 1.0 - seasonRim * 0.5 );
  diffuseColor.rgb = mix( diffuseColor.rgb, SEASON_SNOW, seasonSnow );
}
`;

const FOLIAGE = /* glsl */ `
#include <color_fragment>
{
  vec3 sBase = diffuseColor.rgb;
  float sLeafy = smoothstep( 0.0, 0.06, sBase.g - max( sBase.r, sBase.b ) );
  float sLum = dot( sBase, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 sLeaf = mix( sBase, sBase * uFoliageMul, uFoliageMix );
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
  sBase = mix( sBase, sLeaf, sLeafy );
  // Winter: snow settles on whatever faces the sky.
  float sTop = smoothstep( 0.3, 0.75, vPaintedWorldNY ) * smoothstep( 0.25, 0.55, seasonNoise( vPaintedWorldXZ * 1.3 ) + 0.2 );
  sBase = mix( sBase, SEASON_SNOW, sTop * uSnowCover * 0.9 );
  diffuseColor.rgb = sBase;
}
`;

const DECLS = /* glsl */ `
uniform vec3 uGroundMul;
uniform vec3 uGroundTint;
uniform float uGroundTintMix;
uniform vec3 uFoliageMul;
uniform float uFoliageMix;
uniform float uAutumnLeaves;
uniform float uBlossom;
${SEASON_SNOW_GLSL}
`;

export function createSeasonalPaintedMaterial(
  surface: SeasonalSurface,
  opts: Parameters<typeof createPaintedMaterial>[0] = {},
): THREE.MeshToonMaterial {
  const mat = createPaintedMaterial(opts);
  const painted = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    painted.call(mat, shader, renderer);
    const u = seasonUniforms;
    Object.assign(shader.uniforms, {
      uGroundMul: u.uGroundMul,
      uGroundTint: u.uGroundTint,
      uGroundTintMix: u.uGroundTintMix,
      uFoliageMul: u.uFoliageMul,
      uFoliageMix: u.uFoliageMix,
      uAutumnLeaves: u.uAutumnLeaves,
      uBlossom: u.uBlossom,
      uSnowCover: u.uSnowCover,
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('varying float vPaintedWorldNY;', `varying float vPaintedWorldNY;\n${DECLS}`)
      .replace('#include <color_fragment>', surface === 'ground' ? GROUND : FOLIAGE);
  };
  mat.customProgramCacheKey = () => `painted-season-${surface}`;
  return mat;
}
