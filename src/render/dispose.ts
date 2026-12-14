import * as THREE from 'three';
import { getRampTexture, styleUniforms } from './style';

/** Textures shared by the whole app; scenes must never free them. */
function isGlobalTexture(t: unknown): boolean {
  return t === styleUniforms.uPaper.value || t === getRampTexture();
}

function disposeTexture(t: unknown): void {
  if (t && (t as THREE.Texture).isTexture && !isGlobalTexture(t)) (t as THREE.Texture).dispose();
}

function disposeMaterial(m: THREE.Material): void {
  // Textures are held in material properties (map, normalMap, ...) and, for shader materials, in uniforms.
  for (const v of Object.values(m)) disposeTexture(v);
  const uniforms = (m as THREE.ShaderMaterial).uniforms;
  if (uniforms) for (const u of Object.values(uniforms)) disposeTexture(u?.value);
  m.dispose();
}

/**
 * Frees the GPU resources of everything under `root`: geometry and materials of Mesh, InstancedMesh, Points and
 * Line objects, the textures those materials reference (except the app-global paper and ramp textures), and
 * lights (shadow maps). InstancedMesh buffers are released too. Does not remove `root` from its parent.
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((o) => {
    const r = o as THREE.Mesh & THREE.InstancedMesh & THREE.Light & { isPoints?: boolean; isLine?: boolean };
    if (r.isMesh || r.isPoints || r.isLine) {
      r.geometry?.dispose();
      const mats = Array.isArray(r.material) ? r.material : r.material ? [r.material] : [];
      for (const m of mats) disposeMaterial(m);
    }
    if (r.isInstancedMesh) r.dispose();
    if (r.isLight) r.dispose?.();
  });
}
