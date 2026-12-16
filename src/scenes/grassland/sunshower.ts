import * as THREE from 'three';
import { mulberry32 } from '../../core/random';

const DROP_COUNT = 900;
const BOX_XZ = 32;
const BOX_Y = 18;
const CYCLE_SECONDS = 260; // ~4.3 min calm weather cycle
const RAIN_START = 165;
const RAIN_END = 200;
const RAINBOW_START = 192;
const RAINBOW_END = 250;

const RAIN_VERT = /* glsl */ `
attribute vec3 aSeed;
uniform vec3 uCamera;
uniform float uTime;
uniform float uStrength;
varying float vAlpha;
void main() {
  vec3 box = vec3( ${BOX_XZ.toFixed(1)}, ${BOX_Y.toFixed(1)}, ${BOX_XZ.toFixed(1)} );
  vec3 origin = uCamera - vec3( box.x * 0.5, 4.0, box.z * 0.5 );
  vec3 fall = vec3( uTime * 1.4, -uTime * ( 8.5 + aSeed.x * 3.0 ), uTime * 0.4 );
  vec3 world = mod( position + fall - origin, box ) + origin;
  vec3 rel = ( world - origin ) / box;
  vec3 edge = smoothstep( vec3( 0.0 ), vec3( 0.12 ), rel ) * smoothstep( vec3( 1.0 ), vec3( 0.88 ), rel );
  vAlpha = edge.x * edge.y * edge.z * uStrength * 0.55;
  vec4 mv = viewMatrix * vec4( world, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp( 18.0 / max( -mv.z, 0.5 ), 1.2, 4.5 );
}
`;

const RAIN_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  if ( vAlpha <= 0.005 ) discard;
  vec2 uv = gl_PointCoord - 0.5;
  float streak = smoothstep( 0.5, 0.05, abs( uv.x ) * 2.6 ) * smoothstep( 0.5, 0.0, abs( uv.y ) );
  float a = streak * vAlpha;
  if ( a <= 0.005 ) discard;
  gl_FragColor = vec4( 1.0, 0.96, 0.84, a );
}
`;

const RAINBOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const RAINBOW_FRAG = /* glsl */ `
uniform float uOpacity;
varying vec2 vUv;
void main() {
  if ( uOpacity <= 0.003 ) discard;
  // Soft pastel watercolour spectrum across the arc width (vUv.y in 0..1), fading near the ground ends.
  float endFade = smoothstep( 0.0, 0.16, vUv.x ) * ( 1.0 - smoothstep( 0.84, 1.0, vUv.x ) );
  float bandFade = sin( vUv.y * 3.14159265 );
  float t = vUv.y;
  vec3 c1 = vec3( 0.94, 0.58, 0.56 ); // soft coral red
  vec3 c2 = vec3( 0.97, 0.84, 0.54 ); // warm gold
  vec3 c3 = vec3( 0.62, 0.86, 0.66 ); // pastel mint
  vec3 c4 = vec3( 0.58, 0.78, 0.96 ); // sky blue
  vec3 c5 = vec3( 0.74, 0.64, 0.90 ); // soft lavender
  vec3 col = mix( c1, c2, smoothstep( 0.08, 0.30, t ) );
  col = mix( col, c3, smoothstep( 0.30, 0.52, t ) );
  col = mix( col, c4, smoothstep( 0.52, 0.74, t ) );
  col = mix( col, c5, smoothstep( 0.74, 0.94, t ) );
  float alpha = endFade * bandFade * bandFade * uOpacity * 0.42;
  if ( alpha <= 0.003 ) discard;
  gl_FragColor = vec4( col, alpha );
}
`;

function buildRainbowArc(): THREE.BufferGeometry {
  const segs = 48;
  const rInner = 215;
  const rOuter = 248;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const a = u * Math.PI; // 0 .. PI arch
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    positions.push(ca * rInner, sa * rInner * 0.68 - 10, -255);
    uvs.push(u, 0);
    positions.push(ca * rOuter, sa * rOuter * 0.68 - 10, -255);
    uvs.push(u, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function envelope(t: number, start: number, end: number, fade: number): number {
  if (t <= start || t >= end) return 0;
  const up = Math.min(1, (t - start) / fade);
  const down = Math.min(1, (end - t) / fade);
  return Math.min(up, down);
}

export type WeatherMode = 'auto' | 'clear' | 'sunshower' | 'rainbow';

/**
 * L4: Occasional warm sunlit drizzle across the meadow followed by a delicate pastel watercolour rainbow.
 * Completely idle (zero visible cost) most of the cycle; debuggable via `setMode('clear' | 'sunshower' | 'rainbow')`.
 */
export function createSunshower(seed: number): {
  group: THREE.Group;
  setMode(mode: WeatherMode): void;
  /** `autoScale` (L6 season) scales the automatic showers and rainbows; explicit modes ignore it. */
  update(elapsed: number, cameraPos: THREE.Vector3, reducedMotion?: boolean, autoScale?: number): void;
  dispose(): void;
} {
  const rng = mulberry32(seed + 557);
  const group = new THREE.Group();
  group.name = 'grassland-sunshower';

  const pos = new Float32Array(DROP_COUNT * 3);
  const seeds = new Float32Array(DROP_COUNT * 3);
  for (let i = 0; i < DROP_COUNT; i++) {
    pos[i * 3] = rng() * BOX_XZ;
    pos[i * 3 + 1] = rng() * BOX_Y;
    pos[i * 3 + 2] = rng() * BOX_XZ;
    seeds[i * 3] = rng();
    seeds[i * 3 + 1] = rng();
    seeds[i * 3 + 2] = rng();
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  rainGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  const rainUniforms = {
    uCamera: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uStrength: { value: 0 },
  };
  const rainMat = new THREE.ShaderMaterial({
    uniforms: rainUniforms,
    vertexShader: RAIN_VERT,
    fragmentShader: RAIN_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const rain = new THREE.Points(rainGeo, rainMat);
  rain.name = 'grassland-sunshower-rain';
  rain.frustumCulled = false;
  rain.visible = false;

  const bowGeo = buildRainbowArc();
  const bowUniforms = { uOpacity: { value: 0 } };
  const bowMat = new THREE.ShaderMaterial({
    uniforms: bowUniforms,
    vertexShader: RAINBOW_VERT,
    fragmentShader: RAINBOW_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const rainbow = new THREE.Mesh(bowGeo, bowMat);
  rainbow.name = 'grassland-rainbow';
  rainbow.frustumCulled = false;
  rainbow.renderOrder = 1;
  rainbow.visible = false;

  group.add(rain, rainbow);
  let mode: 'auto' | 'clear' | 'sunshower' | 'rainbow' = 'auto';

  return {
    group,
    setMode(m) {
      mode = m;
    },
    update(elapsed, cameraPos, reducedMotion = false, autoScale = 1) {
      const cycleT = elapsed % CYCLE_SECONDS;
      const auto = Math.min(1, Math.max(0, autoScale));
      let rainStrength =
        mode === 'clear' ? 0 :
        mode === 'sunshower' ? 0.9 :
        mode === 'rainbow' ? 0 :
        envelope(cycleT, RAIN_START, RAIN_END, 7) * auto;
      const bowOpacity =
        mode === 'clear' ? 0 :
        mode === 'rainbow' ? 0.95 :
        mode === 'sunshower' ? 0.55 :
        envelope(cycleT, RAINBOW_START, RAINBOW_END, 9) * auto;

      if (reducedMotion) rainStrength = 0;

      rainUniforms.uCamera.value.copy(cameraPos);
      rainUniforms.uTime.value = elapsed;
      rainUniforms.uStrength.value = rainStrength;
      rain.visible = rainStrength > 0.005;

      bowUniforms.uOpacity.value = bowOpacity;
      rainbow.visible = bowOpacity > 0.005;
    },
    dispose() {
      rainGeo.dispose();
      rainMat.dispose();
      bowGeo.dispose();
      bowMat.dispose();
    },
  };
}
