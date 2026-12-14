import * as THREE from 'three';

const VERT = /* glsl */ `
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D tPortal;
  uniform vec2 uResolution;
  void main() {
    vec2 uv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
    gl_FragColor = texture2D(tPortal, uv);
  }
`;

/**
 * Closed box from the threshold (z = 0) to `depth` behind it (z = depth), drawn BackSide,
 * sampling `tPortal` at gl_FragCoord / uResolution.
 * ShaderMaterial: toneMapped false, fog false, no lights; owns its material. Hidden by default.
 */
export function createPortalSurface(width: number, height: number, depth: number): THREE.Mesh {
  const geo = new THREE.BoxGeometry(width, height, depth);
  geo.translate(0, height * 0.5, depth * 0.5);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      tPortal: { value: null as THREE.Texture | null },
      uResolution: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    toneMapped: false,
    fog: false,
    lights: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'portal-surface';
  mesh.visible = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

export function setPortalTexture(
  surface: THREE.Mesh,
  texture: THREE.Texture | null,
  resolution: THREE.Vector2,
): void {
  const mat = surface.material as THREE.ShaderMaterial;
  mat.uniforms.tPortal.value = texture;
  (mat.uniforms.uResolution.value as THREE.Vector2).copy(resolution);
}
