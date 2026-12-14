import * as THREE from 'three';
import { castleRoute } from './castle/route';
import { addOutline } from '../../render/outline';
import { createPaintedMaterial } from '../../render/painted';

export interface PlaceholderCollider {
  center: THREE.Vector3;
  halfExtents: THREE.Vector3;
  /** Yaw about Y (applied after tiltX). */
  rotationY?: number;
  /** Tilt about X, positive rises toward -Z. */
  tiltX?: number;
}

const STEP_COUNT = 6;
const STEP_H = 0.3;
const STEP_D = 0.4;
const RAMP_DEG = 20;

/** Grey-box stand-in for the castle: tower blocks, a 6-step stair to a 1.8 m platform, and a 20 degree ramp. */
export function createCastlePlaceholder(
  heightAt: (x: number, z: number) => number,
): { group: THREE.Group; colliders: PlaceholderCollider[] } {
  const colliders: PlaceholderCollider[] = [];
  // Temporary: the blocks were laid out around (0, -60); shift them onto the route start (Task 6 deletes this file).
  const start = castleRoute.pointAt(0);
  const dx = start.x - 0;
  const dz = start.z - -60;
  const ground = (x: number, z: number) => heightAt(x + dx, z + dz);
  const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, extra: Partial<PlaceholderCollider> = {}) => {
    colliders.push({ center: new THREE.Vector3(cx + dx, cy, cz + dz), halfExtents: new THREE.Vector3(hx, hy, hz), ...extra });
  };

  // Main blocks, total height about 20 m.
  const base = ground(0, -60);
  box(0, base + 5, -62, 10, 5, 6);
  box(0, base + 10, -64, 4, 10, 4);
  box(-9, base + 7, -60, 2.5, 7, 2.5);
  box(9, base + 6, -60, 2.5, 6, 2.5);
  box(5, base + 13, -62, 2, 3, 2);

  // Front platform (top 1.8 m) and the stairs leading up to it.
  const stairBase = ground(0, -52);
  box(0, stairBase + 0.9, -54.5, 3, 0.9, 1.5);
  for (let k = 1; k <= STEP_COUNT; k++) {
    const h = STEP_H * k;
    // Step 6 is flush against the platform's front face (z = -53); step 1 is furthest out.
    const z = -53 + STEP_D * (STEP_COUNT - k + 0.5);
    box(0, stairBase + h / 2, z, 1.5, h / 2, STEP_D / 2);
  }

  // Ramp rising toward -Z, with a landing at its top.
  const rampBase = ground(14, -45);
  const theta = (RAMP_DEG * Math.PI) / 180;
  const halfLen = 4;
  const halfThick = 0.15;
  const rampCenterY = rampBase + halfLen * Math.sin(theta) - halfThick * Math.cos(theta);
  box(14, rampCenterY, -45, 2, halfThick, halfLen, { tiltX: theta });
  const topY = rampCenterY + halfThick * Math.cos(theta) + halfLen * Math.sin(theta);
  const topZ = -45 + halfThick * Math.sin(theta) - halfLen * Math.cos(theta);
  const landingH = (topY - rampBase) / 2;
  box(14, rampBase + landingH, topZ - 1.5, 2, landingH, 1.5);

  const group = new THREE.Group();
  const material = createPaintedMaterial({ color: 0x9a9a9a });
  for (const c of colliders) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(c.halfExtents.x * 2, c.halfExtents.y * 2, c.halfExtents.z * 2), material);
    mesh.position.copy(c.center);
    mesh.rotation.set(c.tiltX ?? 0, c.rotationY ?? 0, 0, 'YXZ');
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    addOutline(mesh);
    group.add(mesh);
  }
  return { group, colliders };
}
