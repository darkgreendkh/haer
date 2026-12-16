import * as THREE from 'three';

export interface ShaftDef {
  /** World-space anchor at the top/source of the shaft. */
  origin: [number, number, number];
  /** Direction the beam travels downward/outward (normalised internally). */
  direction: [number, number, number];
  length: number;
  widthTop: number;
  widthBottom: number;
  phase?: number;
}

const SHAFT_VERT = /* glsl */ `
attribute float aPhase;
varying vec2 vUv;
varying float vPhase;
void main() {
  vUv = uv;
  vPhase = aPhase;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const SHAFT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
varying float vPhase;

void main() {
  if ( uOpacity <= 0.002 ) discard;
  // Soft across-beam feather and gentle lengthwise fade from source to floor.
  float across = sin( vUv.x * 3.14159265 );
  across = pow( max( across, 0.0 ), 1.8 );
  float along = smoothstep( 0.0, 0.14, vUv.y ) * ( 1.0 - smoothstep( 0.35, 1.0, vUv.y ) );
  float shimmer = 0.86 + 0.14 * sin( uTime * 0.45 + vPhase * 6.283 + vUv.y * 3.0 );
  float alpha = across * along * shimmer * uOpacity;
  if ( alpha <= 0.002 ) discard;
  gl_FragColor = vec4( uColor, alpha );
}
`;

/**
 * Lightweight additive volumetric light shafts (V2) merged into ONE mesh / 1 draw call.
 * Each shaft is built as two crossed vertical-ish ribbons so it reads softly from any angle.
 */
export function createLightShafts(
  name: string,
  defs: readonly ShaftDef[],
  color: THREE.ColorRepresentation = 0xffe8be,
  initialOpacity = 0.18,
): {
  mesh: THREE.Mesh;
  setColor(c: THREE.ColorRepresentation): void;
  setOpacity(opacity: number): void;
  update(elapsed: number): void;
  dispose(): void;
} {
  const positions: number[] = [];
  const uvs: number[] = [];
  const phases: number[] = [];
  const indices: number[] = [];

  const dir = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const sideA = new THREE.Vector3();
  const sideB = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const end = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  defs.forEach((d, idx) => {
    origin.set(...d.origin);
    dir.set(...d.direction).normalize();
    if (Math.abs(dir.dot(up)) > 0.95) {
      sideA.set(1, 0, 0);
    } else {
      sideA.crossVectors(dir, up).normalize();
    }
    sideB.crossVectors(dir, sideA).normalize();
    end.copy(origin).addScaledVector(dir, d.length);
    const ph = d.phase ?? idx * 0.37;

    for (const axis of [sideA, sideB]) {
      const base = positions.length / 3;
      const hw0 = d.widthTop * 0.5;
      const hw1 = d.widthBottom * 0.5;

      tmp.copy(origin).addScaledVector(axis, -hw0);
      positions.push(tmp.x, tmp.y, tmp.z); uvs.push(0, 0); phases.push(ph);

      tmp.copy(origin).addScaledVector(axis, hw0);
      positions.push(tmp.x, tmp.y, tmp.z); uvs.push(1, 0); phases.push(ph);

      tmp.copy(end).addScaledVector(axis, hw1);
      positions.push(tmp.x, tmp.y, tmp.z); uvs.push(1, 1); phases.push(ph);

      tmp.copy(end).addScaledVector(axis, -hw1);
      positions.push(tmp.x, tmp.y, tmp.z); uvs.push(0, 1); phases.push(ph);

      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
  geo.setIndex(indices);

  const uniforms = {
    uColor: { value: new THREE.Color(color) },
    uOpacity: { value: initialOpacity },
    uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SHAFT_VERT,
    fragmentShader: SHAFT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;

  return {
    mesh,
    setColor(c) {
      uniforms.uColor.value.set(c);
    },
    setOpacity(opacity) {
      uniforms.uOpacity.value = Math.max(0, opacity);
      mesh.visible = opacity > 0.002;
    },
    update(elapsed) {
      uniforms.uTime.value = elapsed;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
