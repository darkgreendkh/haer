import * as THREE from 'three';
import { mulberry32 } from '../../core/random';

const COUNT = 900;
const BOX_XZ = 36;
const BOX_Y = 16;

/** Densities (0..1) of each kind of drifting thing; at most one or two are non-zero at a time. */
export interface DriftAmounts {
  petals: number;
  leaves: number;
  snow: number;
}

const VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCamera;
uniform float uTime;
uniform vec3 uAmount; // x petals, y leaves, z snow
uniform vec2 uWind;
uniform float uMotion;
uniform float uScale;
varying float vAlpha;
varying float vKind; // 0 petal, 1 leaf, 2 snow
varying float vSpin;
varying float vTone;
#if SHELTERS > 0
uniform vec3 uShelters[ SHELTERS * 2 ];
#endif
void main() {
  float petal = uAmount.x;
  float leaf = uAmount.y;
  float snow = uAmount.z;
  float total = min( 1.0, petal + leaf + snow );
  vAlpha = 0.0;
  vKind = 0.0;
  vSpin = 0.0;
  vTone = aSeed.w;
  if ( aSeed.z >= total ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    gl_PointSize = 0.0;
    return;
  }
  float pick = aSeed.w * ( petal + leaf + snow );
  vKind = pick < snow ? 2.0 : ( pick < snow + leaf ? 1.0 : 0.0 );
  float t = uTime * uMotion;
  float fallSpeed = vKind > 1.5 ? 0.75 + aSeed.x * 0.5 : ( vKind > 0.5 ? 1.0 + aSeed.x * 0.6 : 0.5 + aSeed.x * 0.35 );
  float carry = vKind > 1.5 ? 0.35 : ( vKind > 0.5 ? 0.8 : 0.6 );
  float swayAmp = vKind > 1.5 ? 0.35 : ( vKind > 0.5 ? 0.9 : 0.6 );
  float phase = aSeed.w * 37.0;
  vec3 drift = vec3( uWind.x * carry * t, -fallSpeed * t, uWind.y * carry * t );
  drift.x += sin( t * ( 0.7 + aSeed.x ) + phase ) * swayAmp;
  drift.z += cos( t * ( 0.55 + aSeed.y ) + phase * 1.3 ) * swayAmp * 0.7;
  vec3 box = vec3( ${BOX_XZ.toFixed(1)}, ${BOX_Y.toFixed(1)}, ${BOX_XZ.toFixed(1)} );
  vec3 origin = uCamera - vec3( box.x * 0.5, 5.0, box.z * 0.5 );
  vec3 world = mod( position + drift - origin, box ) + origin;
  vec3 rel = ( world - origin ) / box;
  vec3 edge = smoothstep( vec3( 0.0 ), vec3( 0.12 ), rel ) * smoothstep( vec3( 1.0 ), vec3( 0.88 ), rel );
  vAlpha = edge.x * edge.y * edge.z;
  #if SHELTERS > 0
  for ( int i = 0; i < SHELTERS; i++ ) {
    if ( all( greaterThanEqual( world, uShelters[ i * 2 ] ) ) && all( lessThanEqual( world, uShelters[ i * 2 + 1 ] ) ) ) vAlpha = 0.0;
  }
  #endif
  vSpin = t * ( 1.2 + aSeed.y * 2.0 ) + phase;
  vec4 mv = viewMatrix * vec4( world, 1.0 );
  gl_Position = projectionMatrix * mv;
  // Metres across: snow 4-7 cm, leaves 7-11 cm, petals 4-6 cm.
  float size = vKind > 1.5 ? 0.04 + aSeed.y * 0.03 : ( vKind > 0.5 ? 0.07 + aSeed.y * 0.04 : 0.04 + aSeed.y * 0.02 );
  gl_PointSize = clamp( size * uScale / max( -mv.z, 0.3 ), 1.0, 22.0 );
}
`;

const FRAG = /* glsl */ `
uniform float uLight;
varying float vAlpha;
varying float vKind;
varying float vSpin;
varying float vTone;
void main() {
  if ( vAlpha <= 0.01 ) discard;
  vec2 uv = gl_PointCoord - 0.5;
  float a;
  vec3 col;
  if ( vKind > 1.5 ) {
    a = smoothstep( 0.5, 0.2, length( uv ) );
    col = vec3( 0.92, 0.93, 0.96 );
  } else {
    // Leaves and petals tumble: a rotating, foreshortened ellipse.
    float c = cos( vSpin );
    float s = sin( vSpin );
    vec2 r = vec2( c * uv.x - s * uv.y, s * uv.x + c * uv.y );
    r.y /= 0.35 + 0.65 * abs( sin( vSpin * 0.7 ) );
    float len = vKind > 0.5 ? 2.2 : 2.6;
    a = smoothstep( 0.5, 0.36, length( vec2( r.x * 1.0, r.y * len ) ) );
    if ( vKind > 0.5 ) {
      col = mix( vec3( 0.62, 0.28, 0.05 ), vec3( 0.52, 0.13, 0.05 ), step( 0.5, vTone ) );
      col = mix( col, vec3( 0.66, 0.47, 0.1 ), step( 0.8, vTone ) );
    } else {
      col = mix( vec3( 0.95, 0.74, 0.8 ), vec3( 0.97, 0.92, 0.9 ), step( 0.6, vTone ) );
    }
  }
  a *= vAlpha * ( vKind > 1.5 ? 0.85 : 0.95 );
  if ( a <= 0.01 ) discard;
  gl_FragColor = vec4( col * uLight, a );
}
`;

/**
 * L6: what drifts down through the air around you: blossom petals in spring, turning leaves in autumn, light snow
 * in winter. One Points draw call in a box that follows the camera (like the sunshower's rain); invisible and
 * free when nothing is falling. Nothing drifts inside `shelters` (a greenhouse, a hut).
 */
export function createSeasonDrift(seed: number, opts: { name?: string; shelters?: readonly THREE.Box3[] } = {}): {
  points: THREE.Points;
  update(elapsed: number, camera: THREE.Vector3, amounts: DriftAmounts, opts: { wind: number; light: number; reducedMotion: boolean }): void;
  dispose(): void;
} {
  const rand = mulberry32(seed + 4441);
  const pos = new Float32Array(COUNT * 3);
  const seeds = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    pos[i * 3] = rand() * BOX_XZ;
    pos[i * 3 + 1] = rand() * BOX_Y;
    pos[i * 3 + 2] = rand() * BOX_XZ;
    for (let k = 0; k < 4; k++) seeds[i * 4 + k] = rand();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const uniforms = {
    uCamera: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uAmount: { value: new THREE.Vector3() },
    uWind: { value: new THREE.Vector2(0.9, 0.27) },
    uMotion: { value: 1 },
    uScale: { value: 800 },
    uLight: { value: 1 },
  };
  const shelters = opts.shelters ?? [];
  const shelterUniform: THREE.Vector3[] = [];
  for (const b of shelters) shelterUniform.push(b.min.clone(), b.max.clone());
  if (shelters.length > 0) Object.assign(uniforms, { uShelters: { value: shelterUniform } });
  const mat = new THREE.ShaderMaterial({
    defines: { SHELTERS: shelters.length },
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.name = opts.name ?? 'grassland-season-drift';
  points.frustumCulled = false;
  points.renderOrder = 2;
  points.visible = false;

  return {
    points,
    update(elapsed, camera, amounts, opts) {
      const calm = opts.reducedMotion ? 0.5 : 1;
      uniforms.uAmount.value.set(amounts.petals * calm, amounts.leaves * calm, amounts.snow * calm);
      points.visible = amounts.petals + amounts.leaves + amounts.snow > 0.005;
      if (!points.visible) return;
      uniforms.uCamera.value.copy(camera);
      uniforms.uTime.value = elapsed;
      uniforms.uMotion.value = opts.reducedMotion ? 0.6 : 1;
      uniforms.uWind.value.set(0.9, 0.27).multiplyScalar(0.6 + opts.wind * 0.8);
      uniforms.uLight.value = opts.light;
      // Pixels per metre at 1 m distance: drawing-buffer height over the vertical view (fov 70 degrees: ~1.4).
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const h = typeof window !== 'undefined' ? window.innerHeight : 720;
      uniforms.uScale.value = (h * dpr) / 1.4;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
