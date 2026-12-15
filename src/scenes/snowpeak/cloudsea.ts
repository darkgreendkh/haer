import * as THREE from 'three';
import { styleUniforms } from '../../render/style';
import type { SnowpeakLayout } from './layout';

const CLOUD_SEA_RADIUS = 1250;

const VERT = /* glsl */ `
uniform float uTime;
varying vec2 vXZ;
varying float vSwell;

void main() {
  vec4 world = modelMatrix * vec4( position, 1.0 );
  // Gentle long-wavelength undulation so the sea of clouds breathes beneath the cliffs.
  float swell =
    1.4 * sin( world.x * 0.018 + uTime * 0.08 ) * cos( world.z * 0.016 - uTime * 0.05 ) +
    0.8 * sin( ( world.x + world.z ) * 0.032 + uTime * 0.11 );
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

void main() {
  vec2 driftA = vec2( uTime * 0.45, -uTime * 0.18 );
  vec2 driftB = vec2( uTime * 0.22, uTime * 0.14 );
  float n1 = fbm2( ( vXZ + driftA ) * 0.014 );
  float n2 = fbm2( ( vXZ - driftB ) * 0.036 + 13.7 );
  // Rounded cumulus pillows biased by vertex swell.
  float billow = clamp( n1 * 0.72 + n2 * 0.28 + vSwell * 0.045, 0.0, 1.0 );

  // Soft three-band watercolour shading matching the painted toon ramp.
  float b1 = smoothstep( 0.34, 0.48, billow );
  float b2 = smoothstep( 0.56, 0.70, billow );
  vec3 col = mix( uShade, uMid, b1 );
  col = mix( col, uTop, b2 );

  float dist = length( vXZ - cameraPosition.xz );
  float fade = smoothstep( 200.0, 980.0, dist );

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
 * Billowing toon-shaded sea of clouds at `layout.cloudSeaY`. Sunlit tops (~0.73 linear luminance) stay below the
 * 0.85 bloom threshold and dissolve seamlessly into `horizon` in the distance.
 */
export function createCloudSea(
  layout: SnowpeakLayout,
  horizon: THREE.Color,
): { mesh: THREE.Mesh; update(elapsed: number): void; dispose(): void } {
  const uniforms = {
    uTime: { value: 0 },
    uTop: { value: new THREE.Color(0xd6dfe9) },
    uMid: { value: new THREE.Color(0xb6c7dd) },
    uShade: { value: new THREE.Color(0x8fa4c3) },
    uHorizon: { value: horizon.clone() },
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
    update(elapsed: number) {
      uniforms.uTime.value = elapsed;
    },
    dispose() {
      ringed.dispose();
      mat.dispose();
    },
  };
}
