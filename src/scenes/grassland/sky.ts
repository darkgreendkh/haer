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

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // Rotation-only view: the sky stays centred on the camera wherever the player walks.
  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
}
`;

const FRAG = /* glsl */ `
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uSunGlow;
uniform vec3 uSunDir;
uniform float uTime;
uniform sampler2D uPaper;
uniform float uPaperStrength;
varying vec3 vDir;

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

void main() {
  vec3 dir = normalize( vDir );
  float up = max( dir.y, 0.0 );
  // Everything except the plain horizon colour fades out toward the horizon, so the sky meets the
  // fully fogged terrain with no visible step.
  float fade = smoothstep( 0.0, 0.25, up );

  // Slowly drifting low-frequency noise: uneven watercolour washes.
  vec3 drift = vec3( uTime * 0.004, 0.0, uTime * 0.0015 );
  float n1 = fbm( dir * 2.5 + drift );
  float n2 = fbm( dir * 5.0 - drift * 1.7 + 11.0 );

  float t = smoothstep( 0.0, 0.65, pow( up, 0.8 ) + ( n1 - 0.5 ) * 0.12 * fade );
  vec3 col = mix( uHorizon, uZenith, t );
  col *= 1.0 + ( n2 - 0.5 ) * 0.1 * fade;

  float d = max( dot( dir, uSunDir ), 0.0 );
  float halo = 0.3 * pow( d, 6.0 ) + 0.9 * pow( d, 300.0 );
  col += uSunGlow * halo * fade;

  float paper = texture2D( uPaper, gl_FragCoord.xy / 256.0 ).r;
  col *= 1.0 + ( paper - 0.5 ) * 2.0 * uPaperStrength * fade;

  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Camera-centred watercolour sky dome: horizon-to-zenith wash, sun halo, drifting noise, paper grain. */
export function createSky(): { mesh: THREE.Mesh; update(elapsed: number): void } {
  const uTime = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uHorizon: { value: HORIZON_COLOR },
      uZenith: { value: ZENITH_COLOR },
      uSunGlow: { value: SUN_GLOW_COLOR },
      uSunDir: { value: SUN_DIRECTION },
      uTime,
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
    update(elapsed: number) {
      uTime.value = elapsed;
    },
  };
}
