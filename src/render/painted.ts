import * as THREE from 'three';
import { getRampTexture, styleUniforms } from './style';

const VERT_PARS = /* glsl */ `
#include <common>
varying vec2 vPaintedWorldXZ;
varying float vPaintedWorldY;
varying float vPaintedWorldNY;
`;

const VERT_WORLD = /* glsl */ `
{
  vec4 paintedWp = vec4( transformed, 1.0 );
  vec3 paintedN = objectNormal;
  #ifdef USE_INSTANCING
    paintedWp = instanceMatrix * paintedWp;
    paintedN = mat3( instanceMatrix ) * paintedN;
  #endif
  paintedWp = modelMatrix * paintedWp;
  vPaintedWorldXZ = paintedWp.xz;
  vPaintedWorldY = paintedWp.y;
  vPaintedWorldNY = normalize( mat3( modelMatrix ) * paintedN ).y;
}
#include <project_vertex>
`;

const PARS = /* glsl */ `
#include <gradientmap_pars_fragment>
uniform sampler2D uPaper;
uniform float uPaperStrength;
uniform vec3 uShadowTint;
uniform vec4 uCloudShadow;
uniform vec4 uGroundDetail;
varying vec2 vPaintedWorldXZ;
varying float vPaintedWorldY;
varying float vPaintedWorldNY;

float cloudHash2( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}
vec2 cellHash2( vec2 p ) {
  return fract( sin( vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 );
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
// Cheap 2D Voronoi edge distance for cobblestone / shore pebbles (V3).
vec2 voronoiGround( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  float d1 = 8.0;
  float d2 = 8.0;
  float id = 0.0;
  for ( int y = -1; y <= 1; y++ ) {
    for ( int x = -1; x <= 1; x++ ) {
      vec2 g = vec2( float( x ), float( y ) );
      vec2 o = cellHash2( i + g );
      vec2 r = g + o - f;
      float d = dot( r, r );
      if ( d < d1 ) {
        d2 = d1;
        d1 = d;
        id = o.x;
      } else if ( d < d2 ) {
        d2 = d;
      }
    }
  }
  return vec2( sqrt( d2 ) - sqrt( d1 ), id );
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

  // V3: world-space procedural micro-detail on near-horizontal ground surfaces (zero extra draw calls).
  if ( uGroundDetail.x > 0.5 && uGroundDetail.y > 0.001 ) {
    float flatMask = smoothstep( 0.70, 0.94, vPaintedWorldNY );
    if ( flatMask > 0.001 ) {
      vec2 gp = vPaintedWorldXZ * uGroundDetail.z;
      float mode = uGroundDetail.x;
      float s = uGroundDetail.y * flatMask;
      // Low-frequency watercolour ground wash present across all outdoor terrains.
      float wash = cloudNoise2( vPaintedWorldXZ * 0.11 ) - 0.5;
      outgoingLight *= 1.0 + wash * 0.14 * s;
      if ( mode < 1.5 ) {
        // Mode 1: meadow brushstroke grain & sunlit turf variation
        float tuft = cloudNoise2( gp * 2.4 ) * 0.65 + cloudNoise2( gp * 6.5 ) * 0.35 - 0.5;
        outgoingLight *= 1.0 + tuft * 0.14 * s;
      } else if ( mode < 2.5 ) {
        // Mode 2: seaside flagstone / cobblestone seams with warm moss hint in joints
        vec2 vor = voronoiGround( gp * 1.15 );
        float seam = 1.0 - smoothstep( 0.04, 0.12, vor.x );
        float stoneVar = ( vor.y - 0.5 ) * 0.14;
        outgoingLight *= 1.0 + stoneVar * s;
        outgoingLight = mix( outgoingLight, outgoingLight * vec3( 0.72, 0.78, 0.66 ), seam * 0.45 * s );
      } else if ( mode < 3.5 ) {
        // Mode 3: starlake shore smooth pebbles & damp earth mottling
        vec2 vor = voronoiGround( gp * 1.9 );
        float pebble = smoothstep( 0.05, 0.22, vor.x );
        outgoingLight *= 1.0 + ( ( vor.y - 0.5 ) * 0.16 + ( pebble - 0.5 ) * 0.1 ) * s;
      } else if ( mode < 4.5 ) {
        // Mode 4: rain garden gravel speckles & subtle wet sheen patches
        float gravel = cloudNoise2( gp * 4.5 ) - 0.5;
        float damp = smoothstep( 0.42, 0.72, cloudNoise2( vPaintedWorldXZ * 0.24 + vec2( 3.1, 1.7 ) ) );
        outgoingLight *= 1.0 + gravel * 0.16 * s;
        outgoingLight = mix( outgoingLight, outgoingLight * vec3( 0.90, 0.96, 1.02 ) + vec3( 0.04, 0.05, 0.06 ) * uGroundDetail.w, damp * 0.35 * s );
      } else {
        // Mode 5: snowpeak wind-carved sastrugi ripples & crisp cool shadow grain
        vec2 windUV = vec2( gp.x * 0.88 - gp.y * 0.46, gp.x * 0.46 + gp.y * 0.88 );
        float ripple = cloudNoise2( vec2( windUV.x * 0.55, windUV.y * 2.4 ) );
        float drift = sin( windUV.y * 3.8 + ripple * 4.2 ) * 0.5 + 0.5;
        vec3 snowTint = mix( vec3( 0.91, 0.94, 1.03 ), vec3( 1.04, 1.03, 1.0 ), drift );
        outgoingLight *= mix( vec3( 1.0 ), snowTint, 0.48 * s );
      }
    }
  }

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

/** MeshToonMaterial on the shared soft ramp, with cool shadow tint, ground micro-detail, cloud shadows, and paper grain. */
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
    shader.uniforms.uGroundDetail = styleUniforms.uGroundDetail;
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
