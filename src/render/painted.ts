import * as THREE from 'three';
import { getRampTexture, styleUniforms } from './style';

const VERT_PARS = /* glsl */ `
#include <common>
varying vec2 vPaintedWorldXZ;
`;

const VERT_WORLD = /* glsl */ `
{
  vec4 paintedWp = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    paintedWp = instanceMatrix * paintedWp;
  #endif
  paintedWp = modelMatrix * paintedWp;
  vPaintedWorldXZ = paintedWp.xz;
}
#include <project_vertex>
`;

const PARS = /* glsl */ `
#include <gradientmap_pars_fragment>
uniform sampler2D uPaper;
uniform float uPaperStrength;
uniform vec3 uShadowTint;
uniform vec4 uCloudShadow;
varying vec2 vPaintedWorldXZ;

float cloudHash2( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}
float cloudNoise2( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( cloudHash2( i ), cloudHash2( i + vec2( 1.0, 0.0 ) ), f.x ),
    mix( cloudHash2( i + vec2( 0.0, 1.0 ) ), cloudHash2( i + vec2( 1.0, 1.0 ) ), f.x ),
    f.y
  );
}
`;

// Runs after all lighting (direct, shadowed, hemisphere) has been accumulated into outgoingLight,
// just before it is written to gl_FragColor. Shadow attenuation is folded into directLight.color
// before RE_Direct_Toon, so a fully shadowed fragment only has indirect light: tinting has to look
// at the final lit/unlit ratio rather than at the ramp lookup.
const MAIN = /* glsl */ `
{
  const vec3 lumaW = vec3( 0.2126, 0.7152, 0.0722 );
  float lit = dot( outgoingLight, lumaW ) / max( dot( diffuseColor.rgb, lumaW ), 1e-4 );
  float shade = 1.0 - smoothstep( 0.3, 0.85, lit );
  vec3 tintHue = uShadowTint / max( dot( uShadowTint, lumaW ), 1e-4 );
  // Drifting low-frequency cloud shadows across outdoor terrain & foliage (V5).
  if ( uCloudShadow.x > 0.001 ) {
    vec2 cp = vPaintedWorldXZ * 0.0085 - uCloudShadow.zw * uCloudShadow.y * 0.022;
    float cn = 0.65 * cloudNoise2( cp ) + 0.35 * cloudNoise2( cp * 2.1 + vec2( 7.3, 4.1 ) );
    float cShade = smoothstep( 0.48, 0.78, cn ) * uCloudShadow.x;
    outgoingLight *= mix( vec3( 1.0 ), vec3( 0.76, 0.81, 0.90 ), cShade );
    shade = max( shade, cShade * 0.6 );
  }
  outgoingLight *= mix( vec3( 1.0 ), tintHue, shade * 0.5 );
  float paper = texture2D( uPaper, gl_FragCoord.xy / 256.0 ).r;
  float lumaPaper = 0.65 + 0.55 * smoothstep( 0.15, 0.85, dot( outgoingLight, lumaW ) );
  outgoingLight *= 1.0 + ( paper - 0.5 ) * 2.0 * uPaperStrength * lumaPaper;
}
#include <opaque_fragment>
`;

/** MeshToonMaterial on the shared soft ramp, with cool shadow tint, drifting cloud shadows, and luminance-weighted paper grain. */
export function createPaintedMaterial(opts: {
  color?: THREE.ColorRepresentation; vertexColors?: boolean; side?: THREE.Side; map?: THREE.Texture;
}): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: opts.color ?? 0xffffff,
    vertexColors: opts.vertexColors ?? false,
    side: opts.side ?? THREE.FrontSide,
    map: opts.map ?? null,
    gradientMap: getRampTexture(),
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPaper = styleUniforms.uPaper;
    shader.uniforms.uPaperStrength = styleUniforms.uPaperStrength;
    shader.uniforms.uShadowTint = styleUniforms.uShadowTint;
    shader.uniforms.uCloudShadow = styleUniforms.uCloudShadow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERT_PARS)
      .replace('#include <project_vertex>', VERT_WORLD);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <gradientmap_pars_fragment>', PARS)
      .replace('#include <opaque_fragment>', MAIN);
  };
  mat.customProgramCacheKey = () => 'painted';
  return mat;
}
