import * as THREE from 'three';
import { styleUniforms } from '../../render/style';
import { SUN_DIR, type SnowpeakLayout } from './layout';

const CLOUD_SEA_RADIUS = 1250;
/**
 * Cloud-top colours, greyer and darker than sunlit snow (about 0.68) so the sea reads as cloud below the ridge, not
 * as the pale horizon haze: sunlit tops 0.59, mid 0.42, shaded troughs 0.27 linear luminance.
 */
const TOP = 0xc3cad6;
const MID = 0xa2afc3;
const SHADE = 0x7f8ea8;
/** Trough-to-top height the billow lighting pretends the cloud tops have, in metres. */
const BILLOW_DEPTH = 40;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uBreath;
varying vec2 vXZ;
varying float vSwell;

void main() {
  vec4 world = modelMatrix * vec4( position, 1.0 );
  // Gentle long-wavelength undulation so the sea of clouds breathes beneath the cliffs (H1).
  float swell =
    1.4 * sin( world.x * 0.018 + uTime * 0.08 ) * cos( world.z * 0.016 - uTime * 0.05 ) +
    0.8 * sin( ( world.x + world.z ) * 0.032 + uTime * 0.11 ) +
    uBreath * 2.2;
  world.y += swell;
  vXZ = world.xz;
  vSwell = swell;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uShade;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform sampler2D uPaper;
uniform float uPaperStrength;
varying vec2 vXZ;
varying float vSwell;

float hash2( vec2 p ) {
  p = fract( p * vec2( 0.3183099, 0.3678794 ) + 0.1 );
  p *= 17.0;
  return fract( p.x * p.y * ( p.x + p.y ) );
}

float noise2( vec2 x ) {
  vec2 i = floor( x );
  vec2 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( hash2( i ), hash2( i + vec2( 1.0, 0.0 ) ), f.x ),
    mix( hash2( i + vec2( 0.0, 1.0 ) ), hash2( i + vec2( 1.0, 1.0 ) ), f.x ),
    f.y
  );
}

float fbm2( vec2 p ) {
  return 0.54 * noise2( p ) + 0.30 * noise2( p * 2.07 + 7.3 ) + 0.16 * noise2( p * 4.13 + 19.1 );
}

/** Billow height (0 .. about 1.35) of the cloud tops: big slow rolls with smaller heaps riding on them. */
float billowHeight( vec2 p ) {
  float h = fbm2( p * 0.012 + vec2( uTime * 0.0045, -uTime * 0.0018 ) );
  h += 0.35 * fbm2( p * 0.034 - vec2( uTime * 0.0021, -uTime * 0.0014 ) + 13.7 );
  return h;
}

void main() {
  // Light the billows like a heaped surface (BILLOW_DEPTH metres from trough to top) under the low sun, so the
  // sea rolls in soft sunlit, mid and shaded steps instead of reading as flat haze.
  const float e = 3.0;
  float h = billowHeight( vXZ ) + vSwell * 0.04;
  float hx = billowHeight( vXZ + vec2( e, 0.0 ) );
  float hz = billowHeight( vXZ + vec2( 0.0, e ) );
  vec3 n = normalize( vec3( -( hx - h ) * ${BILLOW_DEPTH.toFixed(1)} / e, 1.0, -( hz - h ) * ${BILLOW_DEPTH.toFixed(1)} / e ) );
  float lit = smoothstep( 0.1, 0.6, dot( n, uSunDir ) );
  float tone = 0.6 * lit + 0.4 * smoothstep( 0.35, 1.0, h );

  // Soft colour steps, as on the painted toon ramp.
  vec3 col = mix( uShade, uMid, smoothstep( 0.3, 0.42, tone ) );
  col = mix( col, uTop, smoothstep( 0.6, 0.72, tone ) );

  float dist = length( vXZ - cameraPosition.xz );
  float fade = smoothstep( 320.0, 1150.0, dist );

  float paper = texture2D( uPaper, gl_FragCoord.xy / 256.0 ).r;
  col *= 1.0 + ( paper - 0.5 ) * 2.0 * uPaperStrength * ( 1.0 - fade );

  // Melt cleanly into the horizon sky colour at the far edge of the disc.
  col = mix( col, uHorizon, fade );

  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Rolling sea of clouds at `layout.cloudSeaY`: slowly drifting billows lit by the low sun in soft colour steps (sunlit
 * tops about 0.59 linear luminance, under the 0.85 bloom threshold), dissolving into `horizon` in the distance.
 */
export function createCloudSea(
  layout: SnowpeakLayout,
  horizon: THREE.Color,
): { mesh: THREE.Mesh; update(elapsed: number, breathOffset?: number): void; dispose(): void } {
  const uniforms = {
    uTime: { value: 0 },
    uBreath: { value: 0 },
    uTop: { value: new THREE.Color(TOP) },
    uMid: { value: new THREE.Color(MID) },
    uShade: { value: new THREE.Color(SHADE) },
    uHorizon: { value: horizon.clone() },
    uSunDir: { value: SUN_DIR.clone() },
    uPaper: styleUniforms.uPaper,
    uPaperStrength: styleUniforms.uPaperStrength,
  };

  // Radial rings so the vertex wave undulates across the interior of the disc, not just the outer rim.
  const ringed = new THREE.RingGeometry(0.5, CLOUD_SEA_RADIUS, 72, 28);
  ringed.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    fog: false,
  });

  const mesh = new THREE.Mesh(ringed, mat);
  mesh.name = 'snowpeak-cloudsea';
  mesh.position.y = layout.cloudSeaY;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  return {
    mesh,
    update(elapsed: number, breathOffset = 0) {
      uniforms.uTime.value = elapsed;
      uniforms.uBreath.value = breathOffset;
    },
    dispose() {
      ringed.dispose();
      mat.dispose();
    },
  };
}
