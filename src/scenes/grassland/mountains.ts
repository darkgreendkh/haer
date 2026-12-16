import * as THREE from 'three';
import { styleUniforms } from '../../render/style';

interface LayerSpec {
  radius: number;
  baseY: number;
  minH: number;
  amp: number;
  phase: number;
  haze: number; // 0 = near mountain tint, 1 = mostly horizon sky colour
  freq1: number;
  freq2: number;
  freq3: number;
}

/**
 * Four undulating distant mountain silhouette rings surrounding the grassland (V4).
 * Placed beyond the terrain rim (r = 395..820 m) so rolling painted peaks replace the flat bowl edge,
 * each layer progressively lighter and bluer as it melts into the sky horizon.
 */
const LAYERS: readonly LayerSpec[] = [
  { radius: 375, baseY: 38, minH: 52, amp: 24, phase: 0.4, haze: 0.16, freq1: 4, freq2: 9, freq3: 17 },
  { radius: 485, baseY: 32, minH: 88, amp: 34, phase: 1.9, haze: 0.40, freq1: 3, freq2: 7, freq3: 15 },
  { radius: 620, baseY: 24, minH: 128, amp: 46, phase: 3.5, haze: 0.65, freq1: 5, freq2: 11, freq3: 21 },
  { radius: 790, baseY: 16, minH: 172, amp: 58, phase: 5.1, haze: 0.84, freq1: 3, freq2: 8, freq3: 13 },
];

const RING_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const RING_FRAG = /* glsl */ `
uniform vec3 uBaseColor;
uniform vec3 uHorizon;
uniform float uHaze;
uniform sampler2D uPaper;
uniform float uPaperStrength;
varying vec2 vUv;

void main() {
  // Soft misty valley gradient near the bottom, richer watercolour ridge silhouette toward the crest.
  float valleyMist = 1.0 - smoothstep( 0.0, 0.72, vUv.y );
  vec3 ridge = mix( uBaseColor, uHorizon, uHaze );
  vec3 col = mix( ridge, uHorizon, valleyMist * 0.58 );
  // Subtle ridge-top atmospheric glow so peaks sit softly against the sky.
  col = mix( col, uHorizon, smoothstep( 0.92, 1.0, vUv.y ) * 0.18 );

  float paper = texture2D( uPaper, gl_FragCoord.xy / 256.0 ).r;
  col *= 1.0 + ( paper - 0.5 ) * 2.0 * uPaperStrength * ( 1.0 - uHaze * 0.5 );

  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function buildLayerMesh(spec: LayerSpec, segments = 128): {
  mesh: THREE.Mesh;
  uniforms: { uBaseColor: { value: THREE.Color }; uHorizon: { value: THREE.Color } };
} {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const th = u * Math.PI * 2;
    const x = Math.cos(th) * spec.radius;
    const z = Math.sin(th) * spec.radius;
    const ridge =
      spec.minH +
      spec.amp *
        (0.50 * Math.sin(th * spec.freq1 + spec.phase) +
          0.32 * Math.sin(th * spec.freq2 - spec.phase * 1.3) +
          0.18 * Math.cos(th * spec.freq3 + spec.phase * 2.1));
    positions.push(x, spec.baseY, z);
    uvs.push(u, 0);
    positions.push(x, spec.baseY + Math.max(16, ridge), z);
    uvs.push(u, 1);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);

  const uniforms = {
    uBaseColor: { value: new THREE.Color(0x6f8d7b) },
    uHorizon: { value: new THREE.Color(0xe3d6bd) },
    uHaze: { value: spec.haze },
    uPaper: styleUniforms.uPaper,
    uPaperStrength: styleUniforms.uPaperStrength,
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: RING_VERT,
    fragmentShader: RING_FRAG,
    side: THREE.DoubleSide,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `grassland-mountains-${spec.radius}`;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

export interface MountainRange {
  group: THREE.Group;
  setPalette(near: THREE.Color, far: THREE.Color, horizon: THREE.Color): void;
  dispose(): void;
}

/** Four layered painterly mountain rings for the grassland horizon (4 draw calls total). */
export function createMountainRange(): MountainRange {
  const group = new THREE.Group();
  group.name = 'grassland-mountains';
  const built = LAYERS.map((spec) => buildLayerMesh(spec));
  for (const b of built) group.add(b.mesh);

  const tmp = new THREE.Color();
  return {
    group,
    setPalette(near: THREE.Color, far: THREE.Color, horizon: THREE.Color) {
      built.forEach((b, idx) => {
        const t = idx / Math.max(1, built.length - 1);
        tmp.copy(near).lerp(far, t);
        b.uniforms.uBaseColor.value.copy(tmp);
        b.uniforms.uHorizon.value.copy(horizon);
      });
    },
    dispose() {
      for (const b of built) {
        b.mesh.geometry.dispose();
        (b.mesh.material as THREE.Material).dispose();
      }
    },
  };
}
