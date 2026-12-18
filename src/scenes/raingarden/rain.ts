import * as THREE from 'three';
import { RAINGARDEN } from '../../config';
import { mulberry32 } from '../../core/random';

/** Pale blue-grey streaks; linear luminance about 0.6, and mostly transparent, so never near the bloom threshold. */
const RAIN_COLOR = new THREE.Color(0xc9d3dc);
/** Peak streak opacity (at the head, near the camera). */
const RAIN_OPACITY = 0.24;
/** Streak length and width at 1 m (metres); the width grows with distance so far streaks stay about a pixel wide. */
const STREAK_LENGTH = 0.45;
const STREAK_WIDTH = 0.01;
/** Light wind (x, z) in m/s: the streaks lean a few degrees. */
const WIND = new THREE.Vector2(1.1, 0.45);

const VERT = /* glsl */ `
uniform float uTime;
uniform float uBox;
uniform float uSpeed;
uniform float uLength;
uniform float uWidth;
uniform vec3 uCamera;
uniform vec2 uWind;
attribute vec2 aCorner;
attribute float aRand;
varying vec3 vWorld;
varying vec2 vCorner;
varying float vFade;

void main() {
  vec3 vel = vec3( uWind.x, -uSpeed * ( 0.85 + 0.3 * aRand ), uWind.y );
  // Each drop falls through a uBox cube that wraps around the camera.
  vec3 origin = uCamera - 0.5 * uBox;
  vec3 p = origin + mod( position * uBox + vel * uTime - origin, uBox );

  // A thin quad along the fall direction, turned about Y toward the camera.
  vec3 dir = normalize( vel );
  vec3 toCam = uCamera - p;
  float dist = length( toCam );
  vec2 hor = toCam.xz;
  hor = dot( hor, hor ) > 1e-6 ? normalize( hor ) : vec2( 0.0, 1.0 );
  vec3 side = vec3( hor.y, 0.0, -hor.x );
  float grow = 1.0 + dist * 0.12;
  float len = uLength * ( 0.7 + 0.6 * aRand );
  vec3 world = p + side * ( aCorner.x * 0.5 * uWidth * grow ) - dir * ( aCorner.y * len );

  vWorld = world;
  vCorner = aCorner;
  // Fade the drops right at the camera and toward the edge of the box; wider far streaks are fainter.
  vFade = smoothstep( 1.0, 3.5, dist ) * ( 1.0 - smoothstep( uBox * 0.3, uBox * 0.5, dist ) ) / grow;
  gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
}
`;

function fragmentShader(shelters: number): string {
  return /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
#define SHELTERS ${shelters}
#if SHELTERS > 0
uniform vec3 uShelters[ SHELTERS * 2 ];
#endif
varying vec3 vWorld;
varying vec2 vCorner;
varying float vFade;

void main() {
  #if SHELTERS > 0
  for ( int i = 0; i < SHELTERS; i++ ) {
    vec3 lo = uShelters[ i * 2 ];
    vec3 hi = uShelters[ i * 2 + 1 ];
    if ( all( greaterThanEqual( vWorld, lo ) ) && all( lessThanEqual( vWorld, hi ) ) ) discard;
  }
  #endif
  // Soft across the streak, brightest at the falling head, tapering up the tail.
  float across = 1.0 - smoothstep( 0.3, 1.0, abs( vCorner.x ) );
  float along = 1.0 - 0.85 * vCorner.y;
  float a = uOpacity * across * along * vFade;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( uColor, a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
}

/** RAINGARDEN.rainDrops slanted streaks in a RAINGARDEN.rainBox cube wrapped around the camera; one draw call.
 *  Fragments inside any shelter box are discarded. */
export function createRain(shelters: THREE.Box3[]): { mesh: THREE.Mesh; shelterUniform: THREE.Vector3[];
  update(elapsed: number, camera: THREE.Vector3, strength?: number): void; dispose(): void } {
  const n = RAINGARDEN.rainDrops;
  const rng = mulberry32(RAINGARDEN.seed + 101);
  const pos = new Float32Array(n * 4 * 3);
  const corner = new Float32Array(n * 4 * 2);
  const rand = new Float32Array(n * 4);
  // 16-bit indices reach vertex 65535: past 16,383 drops (4 vertices each) they would wrap silently.
  const index = n * 4 > 65535 ? new Uint32Array(n * 6) : new Uint16Array(n * 6);
  const corners = [[-1, 0], [1, 0], [-1, 1], [1, 1]];
  for (let i = 0; i < n; i++) {
    const x = rng();
    const y = rng();
    const z = rng();
    const r = rng();
    for (let k = 0; k < 4; k++) {
      const v = i * 4 + k;
      pos.set([x, y, z], v * 3);
      corner.set(corners[k], v * 2);
      rand[v] = r;
    }
    const b = i * 4;
    index.set([b, b + 2, b + 1, b + 1, b + 2, b + 3], i * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
  geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
  geo.setIndex(new THREE.BufferAttribute(index, 1));

  const shelterUniform: THREE.Vector3[] = [];
  for (const b of shelters) shelterUniform.push(b.min.clone(), b.max.clone());
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uBox: { value: RAINGARDEN.rainBox },
    uSpeed: { value: RAINGARDEN.rainSpeed },
    uLength: { value: STREAK_LENGTH },
    uWidth: { value: STREAK_WIDTH },
    uCamera: { value: new THREE.Vector3() },
    uWind: { value: WIND.clone() },
    uColor: { value: RAIN_COLOR.clone() },
    uOpacity: { value: RAIN_OPACITY },
  };
  if (shelters.length > 0) uniforms.uShelters = { value: shelterUniform };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: fragmentShader(shelters.length),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'raingarden-rain';
  // The box follows the camera in the shader: never cull it (portal projections included); after the glass.
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return {
    mesh,
    shelterUniform,
    /** `strength` (0..1, L6 season) thins the rain; at 0 it is hidden. */
    update(elapsed: number, camera: THREE.Vector3, strength = 1) {
      uniforms.uOpacity.value = RAIN_OPACITY * strength;
      mesh.visible = strength > 0.01;
      uniforms.uTime.value = elapsed;
      (uniforms.uCamera.value as THREE.Vector3).copy(camera);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
