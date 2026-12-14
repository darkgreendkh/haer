import * as THREE from 'three';
import { LIGHTING, RENDER } from '../config';
import { SUN_DIRECTION } from '../scenes/grassland/sky';

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const right = new THREE.Vector3();
const up = new THREE.Vector3();

/**
 * Snaps `focus` to the shadow-map texel grid in light-view space (axes: right, up, toward the sun; floor, not round, so the cell edge is the texel edge; depth is left exact), so the
 * shadow map does not shimmer while the focus moves by less than a texel. Writes into and returns `out`.
 */
export function snapToTexel(focus: THREE.Vector3, sunDir: THREE.Vector3, texel: number, out: THREE.Vector3): THREE.Vector3 {
  right.crossVectors(WORLD_UP, sunDir).normalize();
  up.crossVectors(sunDir, right);
  const x = Math.floor(focus.dot(right) / texel) * texel;
  const y = Math.floor(focus.dot(up) / texel) * texel;
  const z = focus.dot(sunDir);
  return out.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(sunDir, z);
}

const snapped = new THREE.Vector3();

/** Re-centres the sun's shadow frustum on `focus` (usually the player), snapped to the texel grid. */
export function followShadow(
  sun: THREE.DirectionalLight,
  focus: THREE.Vector3,
  sunDir: THREE.Vector3 = SUN_DIRECTION,
): void {
  const texel = (2 * LIGHTING.shadowHalfExtent) / RENDER.shadowMapSize;
  snapToTexel(focus, sunDir, texel, snapped);
  sun.target.position.copy(snapped);
  sun.position.copy(snapped).addScaledVector(sunDir, LIGHTING.sunDistance);
}
