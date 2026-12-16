import * as THREE from 'three';
import { LIGHTING } from '../../config';
import { styleUniforms } from '../../render/style';

/** Unit vector toward the sun (about 37 degrees up); the directional light and the sky glow both use it. */
export const SUN_DIRECTION = new THREE.Vector3(...LIGHTING.sunDirection).normalize();

/**
 * Warm beige at the horizon; also the fog and clear colour, so fogged terrain melts into the sky.
 * Linear luminance about 0.68, below the 0.85 bloom threshold even with paper grain.
 */
export const HORIZON_COLOR = new THREE.Color(0xe3d6bd);
/** Soft zenith blue (linear luminance about 0.37). */
const ZENITH_COLOR = new THREE.Color(0x7fa8d6);
/** Warm glow added around the sun; only the small inner core rises above the bloom threshold. */
const SUN_GLOW_COLOR = new THREE.Color(0xffe2b0);

const SKY_RADIUS = 1500;

export interface SkyOptions {
  horizon: THREE.Color;
  zenith: THREE.Color;
  glowColor: THREE.Color;
  /** Unit vector toward the sun or moon. */
  glowDir: THREE.Vector3;
  /** 0 = the grassland sun halo; > 0 = a crisp disc of this angular radius (radians), e.g. the moon. */
  discRadius: number;
  /** 0..1 star density, fading out toward the horizon, twinkling with uTime. */
  stars: number;
  /** Watercolour noise strength, 1 = grassland. */
  wash: number;
  /** Painted high cirrus & stratus layer strength (0..1, V5). Auto-disabled on starry skies if omitted. */
  cirrus?: number;
}

export type SkyUniforms = Record<string, THREE.IUniform>;

/** The grassland afternoon. */
const GRASSLAND_SKY: SkyOptions = {
  horizon: HORIZON_COLOR,
  zenith: ZENITH_COLOR,
  glowColor: SUN_GLOW_COLOR,
  glowDir: SUN_DIRECTION,
  discRadius: 0,
  stars: 0,
  wash: 1,
};

/**
 * GLSL: the sky uniforms plus `vec3 skyColor( vec3 dir )` for a unit direction (no paper grain, no tone mapping),
 * the sum of `skyWash`, `skyGlow` (sun halo or moon disc), `skyStars` and `skyMeteor`, which other shaders (a lake's
 * reflection) may also use on their own. They include it and share the sky's uniforms.
 */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uSunGlow;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uDiscRadius;
uniform float uStars;
uniform float uWash;
uniform float uCirrus;
uniform vec4 uMeteor;

float hash3( vec3 p ) {
  p = fract( p * 0.3183099 + 0.1 );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}

float valueNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( hash3( i ), hash3( i + vec3( 1, 0, 0 ) ), f.x ),
         mix( hash3( i + vec3( 0, 1, 0 ) ), hash3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( hash3( i + vec3( 0, 0, 1 ) ), hash3( i + vec3( 1, 0, 1 ) ), f.x ),
         mix( hash3( i + vec3( 0, 1, 1 ) ), hash3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}

float fbm( vec3 p ) {
  return 0.55 * valueNoise( p ) + 0.3 * valueNoise( p * 2.1 ) + 0.15 * valueNoise( p * 4.3 );
}

/** Fades the sky's details toward the horizon, where it meets the fully fogged terrain. */
float skyFade( vec3 dir ) {
  return smoothstep( 0.0, 0.25, max( dir.y, 0.0 ) );
}

/** The watercolour wash from horizon to zenith, without the sun or moon and the stars. */
vec3 skyWash( vec3 dir ) {
  float up = max( dir.y, 0.0 );
  // Everything except the plain horizon colour fades out toward the horizon, so the sky meets the
  // fully fogged terrain with no visible step.
  float fade = skyFade( dir );

  // Slowly drifting low-frequency noise: uneven watercolour washes.
  vec3 drift = vec3( uTime * 0.004, 0.0, uTime * 0.0015 );
  float n1 = fbm( dir * 2.5 + drift );
  float n2 = fbm( dir * 5.0 - drift * 1.7 + 11.0 );

  float t = smoothstep( 0.0, 0.65, pow( up, 0.8 ) + ( n1 - 0.5 ) * 0.12 * uWash * fade );
  vec3 col = mix( uHorizon, uZenith, t );
  col *= 1.0 + ( n2 - 0.5 ) * 0.1 * uWash * fade;

  // High painted cirrus & stratus brushstrokes drifting slowly across the sky dome (V5).
  if ( uCirrus > 0.001 ) {
    vec2 dome = dir.xz / ( max( up, 0.06 ) + 0.16 );
    vec2 flow = vec2( uTime * 0.008, uTime * 0.0022 );
    vec3 p1 = vec3( dome.x * 0.55 - flow.x, dome.y * 1.35 - flow.y, 1.7 );
    float warp = fbm( p1 * 0.8 + vec3( 4.1, 2.3, 0.0 ) );
    float wisp = fbm( vec3( p1.x + warp * 0.85, p1.y * 1.45 - warp * 0.4, 3.1 ) );
    float cirrusMask = smoothstep( 0.54, 0.82, wisp ) * smoothstep( 0.08, 0.42, up );
    float stratus = smoothstep( 0.46, 0.78, fbm( vec3( dome * 0.35 - flow * 0.5, 6.2 ) ) )
                  * smoothstep( 0.04, 0.22, up ) * ( 1.0 - smoothstep( 0.45, 0.85, up ) );
    float sunSide = pow( max( dot( dir, uSunDir ), 0.0 ), 3.0 );
    vec3 cirrusCol = mix( vec3( 0.92, 0.90, 0.87 ), vec3( 0.99, 0.86, 0.68 ), sunSide * 0.75 );
    float cover = clamp( cirrusMask * 0.42 + stratus * 0.22, 0.0, 0.55 ) * uCirrus * fade;
    col = mix( col, cirrusCol, cover );
  }
  return col;
}

/** The sun's halo, or the moon's crisp disc when uDiscRadius > 0. */
vec3 skyGlow( vec3 dir ) {
  float fade = skyFade( dir );
  float d = dot( dir, uSunDir );
  if ( uDiscRadius > 0.0 ) {
    // A crisp disc (the moon) with a soft rim a few percent of its radius wide.
    float ang = acos( clamp( d, -1.0, 1.0 ) );
    return uSunGlow * ( 1.0 - smoothstep( uDiscRadius * 0.9, uDiscRadius, ang ) ) * fade;
  }
  float s = max( d, 0.0 );
  float halo = 0.3 * pow( s, 6.0 ) + 0.9 * pow( s, 300.0 );
  return uSunGlow * halo * fade;
}

/** Twinkling stars (zero when uStars is 0). */
vec3 skyStars( vec3 dir ) {
  if ( uStars <= 0.0 ) return vec3( 0.0 );
  // One candidate star per grid cell of the direction; a hashed fraction of cells is lit, slowly twinkling.
  // Lit cores reach about 1.2-2.4 linear, above the 0.85 bloom threshold.
  vec3 p = dir * 140.0;
  vec3 cell = floor( p );
  float h = hash3( cell );
  vec3 jitter = vec3( hash3( cell + 17.1 ), hash3( cell + 31.7 ), hash3( cell + 47.3 ) ) * 0.6 + 0.2;
  float r = length( fract( p ) - jitter );
  float core = 1.0 - smoothstep( 0.06, 0.16, r );
  float lit = step( 1.0 - 0.07 * uStars, h );
  float twinkle = 0.75 + 0.25 * sin( uTime * ( 0.6 + 1.6 * hash3( cell + 5.3 ) ) + h * 40.0 );
  return vec3( 1.0, 0.96, 0.88 ) * ( 2.4 * lit * core * twinkle * skyFade( dir ) );
}

/**
 * A shooting star (zero unless uMeteor.w > 0): its head crosses the patch of sky at azimuth atan2(z, x) = uMeteor.x,
 * elevation uMeteor.y, falling diagonally over METEOR_ARC radians as the progress uMeteor.z runs 0..1, with a thin
 * tapering tail behind it. Head and tail core are far above the bloom threshold; it fades in and out with progress.
 */
vec3 skyMeteor( vec3 dir ) {
  if ( uMeteor.w <= 0.0 ) return vec3( 0.0 );
  const float METEOR_ARC = 0.5;
  const float METEOR_TAIL = 0.13;
  const float METEOR_WIDTH = 0.0035;
  float ca = cos( uMeteor.x );
  float sa = sin( uMeteor.x );
  float ce = cos( uMeteor.y );
  float se = sin( uMeteor.y );
  vec3 centre = vec3( ce * ca, se, ce * sa );
  vec3 east = vec3( -sa, 0.0, ca );
  vec3 up = vec3( -se * ca, ce, -se * sa );
  vec3 fall = normalize( east * 0.8 - up * 0.6 );
  vec3 head = normalize( centre + fall * ( uMeteor.z - 0.5 ) * METEOR_ARC );
  if ( dot( dir, head ) < 0.95 ) return vec3( 0.0 );
  vec3 motion = normalize( fall - head * dot( fall, head ) );
  vec3 side = cross( head, motion );
  float along = dot( dir, motion );
  float across = dot( dir, side );
  // Tail: behind the head (along < 0), fading and narrowing toward its end.
  float taper = clamp( 1.0 + along / METEOR_TAIL, 0.0, 1.0 ) * step( along, 0.0 );
  float w = METEOR_WIDTH * ( 0.35 + 0.65 * taper );
  float tail = taper * exp( -( across * across ) / ( w * w ) );
  float glow = exp( -( along * along + across * across ) / ( 2.0 * METEOR_WIDTH * METEOR_WIDTH ) );
  float life = sin( clamp( uMeteor.z, 0.0, 1.0 ) * 3.14159265 );
  return vec3( 0.92, 0.96, 1.0 ) * ( 2.2 * tail + 3.0 * glow ) * life * skyFade( dir );
}

vec3 skyColor( vec3 dir ) {
  return skyWash( dir ) + skyGlow( dir ) + skyStars( dir ) + skyMeteor( dir );
}
`;

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // Rotation-only view: the sky stays centred on the camera wherever the player walks.
  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
}
`;

const FRAG = /* glsl */ `
${SKY_GLSL}
uniform sampler2D uPaper;
uniform float uPaperStrength;
varying vec3 vDir;

void main() {
  vec3 dir = normalize( vDir );
  vec3 col = skyColor( dir );

  float paper = texture2D( uPaper, gl_FragCoord.xy / 256.0 ).r;
  col *= 1.0 + ( paper - 0.5 ) * 2.0 * uPaperStrength * skyFade( dir );

  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Camera-centred watercolour sky dome: horizon-to-zenith wash, sun halo or moon disc, optional stars, drifting
 * noise, paper grain. With no options it is the grassland sky. Options only set uniforms, so every sky shares
 * one shader program; `uniforms` are the SKY_GLSL uniforms (shared objects, so uTime updates reach every user).
 */
export function createSky(opts?: Partial<SkyOptions>): { mesh: THREE.Mesh; uniforms: SkyUniforms; update(elapsed: number): void } {
  const o = { ...GRASSLAND_SKY, ...opts };
  const cirrus = o.cirrus !== undefined ? o.cirrus : o.stars > 0 ? 0 : 0.62;
  const uniforms: SkyUniforms = {
    uHorizon: { value: o.horizon.clone() },
    uZenith: { value: o.zenith.clone() },
    uSunGlow: { value: o.glowColor.clone() },
    uSunDir: { value: o.glowDir.clone() },
    uTime: { value: 0 },
    uDiscRadius: { value: o.discRadius },
    uStars: { value: o.stars },
    uWash: { value: o.wash },
    uCirrus: { value: cirrus },
    /** Shooting star: (azimuth atan2(z, x), elevation, progress 0..1, active 0/1); inactive in every sky by default. */
    uMeteor: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...uniforms,
      uPaper: styleUniforms.uPaper,
      uPaperStrength: styleUniforms.uPaperStrength,
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 48, 24), material);
  mesh.name = 'sky';
  // Drawn first and writes no depth, so it never hides anything; it follows the camera, so never cull it.
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return {
    mesh,
    uniforms,
    update(elapsed: number) {
      uniforms.uTime.value = elapsed;
    },
  };
}
