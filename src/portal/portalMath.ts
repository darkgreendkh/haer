import * as THREE from 'three';
import type { SpawnPoint } from '../core/GameScene';

const RY_PI = new THREE.Matrix4().makeRotationY(Math.PI);
const TMP_INV = new THREE.Matrix4();
const TMP_MAT = new THREE.Matrix4();
const TMP_FWD = new THREE.Vector3();
const TMP_PREV = new THREE.Vector3();
const TMP_NEXT = new THREE.Vector3();
const TMP_PLANE = new THREE.Plane();
const TMP_CLIP = new THREE.Vector4();
const TMP_Q = new THREE.Vector4();

/**
 * out = to.matrixWorld · Ry(π) · from.matrixWorld⁻¹
 * Maps points near `from` to the matching points behind `to`.
 */
export function portalMatrix(from: THREE.Object3D, to: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4 {
  from.updateWorldMatrix(true, false);
  to.updateWorldMatrix(true, false);
  TMP_INV.copy(from.matrixWorld).invert();
  return out.copy(to.matrixWorld).multiply(RY_PI).multiply(TMP_INV);
}

/**
 * Maps a player's foot position and yaw across two portals.
 */
export function mapSpawn(feet: THREE.Vector3, yaw: number, from: THREE.Object3D, to: THREE.Object3D): SpawnPoint {
  portalMatrix(from, to, TMP_MAT);
  const position = feet.clone().applyMatrix4(TMP_MAT);
  // Forward direction in world space for yaw=0 is -Z, rotating CCW about +Y as yaw grows.
  TMP_FWD.set(-Math.sin(yaw), 0, -Math.cos(yaw)).transformDirection(TMP_MAT);
  const mappedYaw = Math.atan2(-TMP_FWD.x, -TMP_FWD.z);
  return { position, yaw: mappedYaw };
}

/**
 * Replaces camera.projectionMatrix (and its inverse) with an oblique one whose
 * near plane is `plane` (in world space, normal pointing into the kept/visible half-space).
 * Based on Eric Lengyel, "Oblique View Frustum Depth Projection and Clipping" (JGT 2005).
 */
export function obliqueProjection(camera: THREE.PerspectiveCamera, plane: THREE.Plane): void {
  if (camera.matrixAutoUpdate) camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

  TMP_PLANE.copy(plane).applyMatrix4(camera.matrixWorldInverse);
  // Only apply oblique clipping when the camera lies on the clipped side of the plane
  // (camera origin at 0 has signed distance TMP_PLANE.constant < 0).
  if (TMP_PLANE.constant >= -1e-4) return;

  TMP_CLIP.set(TMP_PLANE.normal.x, TMP_PLANE.normal.y, TMP_PLANE.normal.z, TMP_PLANE.constant);

  // Opposite far-plane corner in clip space, transformed into camera space.
  TMP_Q.set(Math.sign(TMP_CLIP.x), Math.sign(TMP_CLIP.y), 1, 1);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  TMP_Q.applyMatrix4(camera.projectionMatrixInverse);

  const dot = TMP_CLIP.dot(TMP_Q);
  if (dot <= 1e-6) return;

  const scale = 2 / dot;
  const e = camera.projectionMatrix.elements;
  // Replace row 2 (0-indexed) with scaled clip plane minus row 3.
  e[2] = TMP_CLIP.x * scale - e[3];
  e[6] = TMP_CLIP.y * scale - e[7];
  e[10] = TMP_CLIP.z * scale - e[11];
  e[14] = TMP_CLIP.w * scale - e[15];

  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

/**
 * True when the segment prev→next crosses from local z ≤ 0 to z > 0 of `anchor`
 * inside the doorway rectangle (x in [-width/2, width/2], y in [-0.5, height]).
 */
export function crossedThreshold(
  prev: THREE.Vector3,
  next: THREE.Vector3,
  anchor: THREE.Object3D,
  width: number,
  height: number,
): boolean {
  anchor.updateWorldMatrix(true, false);
  TMP_INV.copy(anchor.matrixWorld).invert();
  TMP_PREV.copy(prev).applyMatrix4(TMP_INV);
  TMP_NEXT.copy(next).applyMatrix4(TMP_INV);

  if (TMP_PREV.z > 0 || TMP_NEXT.z <= 0) return false;
  const dz = TMP_NEXT.z - TMP_PREV.z;
  const t = dz > 0 ? -TMP_PREV.z / dz : 1;
  const cx = TMP_PREV.x + (TMP_NEXT.x - TMP_PREV.x) * t;
  const cy = TMP_PREV.y + (TMP_NEXT.y - TMP_PREV.y) * t;
  return Math.abs(cx) <= width * 0.5 && cy >= -0.5 && cy <= height;
}
