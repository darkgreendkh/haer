import * as THREE from 'three';
import { styleUniforms } from '../../render/style';
import { SKY_GLSL, type SkyUniforms } from '../grassland/sky';
import { type RippleRings, rippleGlsl } from '../world/ripples';
import { FOG_FAR, FOG_NEAR, type StarlakeLayout } from './layout';
import { TREELINE_COLOR } from './shore';

/** Covers the whole lake (shore radius at most lakeRadius + 3); the land hides the rim. */
const LAKE_DISC_RADIUS = 40;
/** Deep water seen straight down, mixed under the reflection by the Fresnel term. */
const DEEP_COLOR = new THREE.Color(0x0c1426);
/**
 * The moon's reflection: a soft Gaussian lobe (angular width in radians) around the moon's direction, added after
 * the Fresnel mix with this gain on the sky's moon colour, so its core stays above the bloom threshold like the sky's
 * moon. Wider than the disc (0.03 rad), so the perturbed normal breaks it into a soft, shimmering patch rather than
 * cutting the crisp disc into hard-edged pieces.
 */
export const MOON_GLINT = { width: 0.05, gain: 1.2 };
/** Lantern reflections the lake can draw at once (setGlint slots 0..3). */
export const LANTERN_GLINTS = 4;
/**
 * A lit lantern's reflection: a tall streak (angular Gaussian, narrow across and long up and down the view, as rippled
 * water stretches a lamp's image), wavering sideways with time; its core (warm colour x gain, linear luminance about
 * 1.05) clears the bloom threshold like the lantern itself.
 */
const LANTERN_GLINT = { color: 0xffc27a, gain: 1.7, across: 0.035, up: 0.35, waver: 0.012 };

const VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4( position, 1.0 );
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

function fragmentShader(rippleCapacity: number, treeTerms: number): string {
  return /* glsl */ `
${SKY_GLSL}
${rippleGlsl(rippleCapacity)}
#define TREE_TERMS ${treeTerms}
uniform vec3 uTreeTerms[ TREE_TERMS ];
uniform float uTreeBase;
uniform float uTreeRadius;
uniform vec3 uTreeColor;
uniform vec3 uDeep;
uniform float uGlintWidth;
uniform float uGlintGain;
#define LANTERN_GLINTS ${LANTERN_GLINTS}
uniform vec4 uLanterns[ LANTERN_GLINTS ];
uniform vec3 uLanternGlow;
uniform vec3 uLanternShape;
uniform float uFogNear;
uniform float uFogFar;
uniform sampler2D uPaper;
uniform float uPaperStrength;
varying vec3 vWorldPos;

/** The distant treeline's top edge at an azimuth atan(z, x): base + sum of amp * sin(freq * az + phase). */
float lakeTreelineHeight( float az ) {
  float h = uTreeBase;
  for ( int i = 0; i < TREE_TERMS; i++ ) {
    vec3 t = uTreeTerms[ i ];
    h += t.x * sin( t.y * az + t.z );
  }
  return h;
}

float lakeHash( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}

float lakeNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 ); // quintic: a smooth gradient, no faceted cell edges
  return mix( mix( lakeHash( i ), lakeHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( lakeHash( i + vec2( 0.0, 1.0 ) ), lakeHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}

/** Slope of fine, slowly drifting value noise (two octaves): the calm night surface is never quite a perfect mirror. */
vec2 lakeNoiseSlope( vec2 p ) {
  const float e = 0.12;
  vec2 q1 = p * 0.8 + vec2( uTime * 0.05, uTime * 0.03 );
  vec2 q2 = p * 2.1 - vec2( uTime * 0.04, -uTime * 0.06 ) + 17.0;
  float n1 = lakeNoise( q1 );
  float n2 = lakeNoise( q2 );
  vec2 g1 = vec2( lakeNoise( q1 + vec2( e, 0.0 ) ) - n1, lakeNoise( q1 + vec2( 0.0, e ) ) - n1 );
  vec2 g2 = vec2( lakeNoise( q2 + vec2( e, 0.0 ) ) - n2, lakeNoise( q2 + vec2( 0.0, e ) ) - n2 );
  return ( g1 * 0.8 * 0.016 + g2 * 2.1 * 0.006 ) / e;
}

void main() {
  vec2 slope = rippleSlope( vWorldPos.xz ) + lakeNoiseSlope( vWorldPos.xz );
  vec3 N = normalize( vec3( -slope.x, 1.0, -slope.y ) );
  vec3 V = normalize( vWorldPos - cameraPosition );
  vec3 R = reflect( V, N );
  R.y = max( R.y, 0.002 );
  R = normalize( R );

  // The sky wash, the stars and a passing meteor mirrored; the moon is added below as its own soft glint.
  vec3 refl = skyWash( R ) + skyStars( R ) + skyMeteor( R );
  float tree = 0.0;

  // The treeline mirrored: follow R to the treeline cylinder and compare with its top edge there.
  vec2 p = vWorldPos.xz;
  vec2 d = R.xz;
  float a = dot( d, d );
  if ( a > 1e-6 ) {
    float b = dot( p, d );
    float c = dot( p, p ) - uTreeRadius * uTreeRadius;
    float t = ( -b + sqrt( max( b * b - a * c, 0.0 ) ) ) / a;
    vec3 hit = vWorldPos + R * t;
    float h = lakeTreelineHeight( atan( hit.z, hit.x ) );
    float aa = 0.002 * t + 0.05;
    tree = 1.0 - smoothstep( h - aa, h + aa, hit.y );
    float fogT = smoothstep( uFogNear, uFogFar, distance( cameraPosition, vWorldPos ) + t );
    refl = mix( refl, mix( uTreeColor, uHorizon, fogT ), tree );
  }

  float cosV = clamp( dot( -V, N ), 0.0, 1.0 );
  float fresnel = mix( 0.6, 0.95, pow( 1.0 - cosV, 4.0 ) );
  vec3 col = mix( uDeep, refl, fresnel );

  // The moon mirrored: bright like the sky's moon (not dimmed by the Fresnel mix), soft-edged, and broken up and
  // shimmering wherever the ripples and noise tilt the normal.
  float moonAng = acos( clamp( dot( R, uSunDir ), -1.0, 1.0 ) ) / uGlintWidth;
  col += uSunGlow * uGlintGain * exp( -moonAng * moonAng ) * skyFade( uSunDir ) * ( 1.0 - tree );

  // Lit lanterns mirrored, also after the Fresnel mix so they stay bright: where R points at a lantern (x, y, z; w =
  // intensity), a streak narrow across (azimuth) and long up and down (elevation), wavering sideways.
  vec2 rFlat = R.xz / max( length( R.xz ), 1e-4 );
  for ( int i = 0; i < LANTERN_GLINTS; i++ ) {
    vec4 lantern = uLanterns[ i ];
    if ( lantern.w <= 0.0 ) continue;
    vec3 L = normalize( lantern.xyz - vWorldPos );
    vec2 lFlat = L.xz / max( length( L.xz ), 1e-4 );
    if ( dot( rFlat, lFlat ) <= 0.0 ) continue;
    float across = rFlat.x * lFlat.y - rFlat.y * lFlat.x
      + uLanternShape.z * sin( uTime * 1.7 + ( vWorldPos.x + vWorldPos.z ) * 2.3 + float( i ) * 1.9 );
    float up = R.y - L.y;
    col += uLanternGlow * lantern.w
      * exp( -across * across / ( uLanternShape.x * uLanternShape.x ) - up * up / ( uLanternShape.y * uLanternShape.y ) );
  }

  float paper = texture2D( uPaper, gl_FragCoord.xy / 256.0 ).r;
  col *= 1.0 + ( paper - 0.5 ) * 2.0 * uPaperStrength;
  col = mix( col, uHorizon, smoothstep( uFogNear, uFogFar, distance( cameraPosition, vWorldPos ) ) );

  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
}

/**
 * Mirror-calm lake at layout.waterY: reflect(view, normal) looks up the shared sky (so the wash and the stars appear
 * in the water, and the moon as a soft, bright glint around its mirror direction), reflected directions below the treeline's edge take the treeline colour, ripples and fine noise
 * bend the normal, Fresnel 0.6-0.95 over deep water. Near shore scenery is not reflected (no extra render pass), but
 * up to LANTERN_GLINTS lit lanterns are, as wavering streaks (setGlint). Shares the sky's uniform objects (uTime and
 * the meteor included) and the ripple rings' uniforms.
 */
export function createLake(layout: StarlakeLayout, sky: SkyUniforms, ripples: RippleRings): {
  mesh: THREE.Mesh;
  update(elapsed: number): void;
  /** Lantern glint `i` (0..LANTERN_GLINTS-1) at world `pos`; intensity 0 = unlit (no streak). */
  setGlint(i: number, pos: THREE.Vector3, intensity: number): void;
  dispose(): void;
} {
  const geo = new THREE.CircleGeometry(LAKE_DISC_RADIUS, 96);
  geo.rotateX(-Math.PI / 2);
  const { treeline } = layout;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...sky,
      ...ripples.uniforms,
      uTreeTerms: { value: treeline.terms.map(([amp, freq, phase]) => new THREE.Vector3(amp, freq, phase)) },
      uTreeBase: { value: treeline.base },
      uTreeRadius: { value: treeline.radius },
      uTreeColor: { value: TREELINE_COLOR },
      uDeep: { value: DEEP_COLOR },
      uGlintWidth: { value: MOON_GLINT.width },
      uGlintGain: { value: MOON_GLINT.gain },
      uLanterns: { value: Array.from({ length: LANTERN_GLINTS }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uLanternGlow: { value: new THREE.Color(LANTERN_GLINT.color).multiplyScalar(LANTERN_GLINT.gain) },
      uLanternShape: { value: new THREE.Vector3(LANTERN_GLINT.across, LANTERN_GLINT.up, LANTERN_GLINT.waver) },
      uFogNear: { value: FOG_NEAR },
      uFogFar: { value: FOG_FAR },
      uPaper: styleUniforms.uPaper,
      uPaperStrength: styleUniforms.uPaperStrength,
    },
    vertexShader: VERT,
    fragmentShader: fragmentShader(ripples.uniforms.uRipples.value.length, treeline.terms.length),
    fog: false,
    lights: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'starlake-lake';
  mesh.position.y = layout.waterY;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return {
    mesh,
    update(elapsed: number) {
      ripples.update(elapsed);
    },
    setGlint(i: number, pos: THREE.Vector3, intensity: number) {
      if (!Number.isInteger(i) || i < 0 || i >= LANTERN_GLINTS) {
        throw new RangeError(`lake glint ${i}: the lake has slots 0..${LANTERN_GLINTS - 1}`);
      }
      (mat.uniforms.uLanterns.value as THREE.Vector4[])[i].set(pos.x, pos.y, pos.z, Math.max(0, intensity));
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
