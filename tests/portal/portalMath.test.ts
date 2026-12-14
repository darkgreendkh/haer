import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { crossedThreshold, mapSpawn, obliqueProjection, portalMatrix } from '../../src/portal/portalMath';

function makeDoor(x: number, y: number, z: number, rotY: number): THREE.Object3D {
  const obj = new THREE.Object3D();
  obj.position.set(x, y, z);
  obj.rotation.y = rotY;
  obj.updateMatrixWorld(true);
  return obj;
}

function worldOf(door: THREE.Object3D, x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z).applyMatrix4(door.matrixWorld);
}

function expectClose(a: THREE.Vector3, b: THREE.Vector3, digits = 5): void {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
  expect(a.z).toBeCloseTo(b.z, digits);
}

function wrap(rad: number): number {
  let a = rad % (2 * Math.PI);
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

describe('portalMath', () => {
  const A = makeDoor(7.3, 0, -0.3, Math.PI / 2); // local +Z points +X
  const B = makeDoor(5, 3, 40, 0);               // local +Z points +Z

  test('portalMatrix maps the near threshold onto the far threshold', () => {
    const m = portalMatrix(A, B, new THREE.Matrix4());
    expectClose(worldOf(A, 0, 0, 0).applyMatrix4(m), worldOf(B, 0, 0, 0));
    // 1 m in front of A (near side, local z = -1) maps to 1 m behind B (local z = +1)
    expectClose(worldOf(A, 0, 0, -1).applyMatrix4(m), worldOf(B, 0, 0, 1));
    // Left/right mirrors across the doorway
    expectClose(worldOf(A, 0.4, 1.2, -1).applyMatrix4(m), worldOf(B, -0.4, 1.2, 1));
  });

  test('mapSpawn keeps the offset and turns yaw by the doors\' difference', () => {
    // Player at A local (0.2, 0, 0.05), yaw = -pi/2 (facing +X, walking through A)
    const s = mapSpawn(worldOf(A, 0.2, 0, 0.05), -Math.PI / 2, A, B);
    expectClose(s.position, worldOf(B, -0.2, 0, -0.05));
    expect(wrap(s.yaw)).toBeCloseTo(0, 6);
  });

  test('obliqueProjection clips what lies behind the far door and keeps what lies in front', () => {
    const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 200);
    // Virtual camera 2 m behind B (local z = +2), looking toward B and out into the town (-Z)
    cam.position.copy(worldOf(B, 0, 1.6, 2));
    cam.lookAt(worldOf(B, 0, 1.6, -10));
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    // Threshold plane of B with normal pointing into the town (-Z in B local)
    const normal = new THREE.Vector3(0, 0, -1).applyQuaternion(B.quaternion).normalize();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, B.position);

    obliqueProjection(cam, plane);

    const projectZ = (p: THREE.Vector3): number => p.clone().project(cam).z;

    // 0.5 m behind the threshold (between camera and doorway): clipped (NDC z < -1)
    expect(projectZ(worldOf(B, 0, 1.6, 0.5))).toBeLessThan(-1);
    // 0.5 m in front of the threshold (into the town): kept
    const nearTownZ = projectZ(worldOf(B, 0, 1.6, -0.5));
    expect(nearTownZ).toBeGreaterThanOrEqual(-1);
    expect(nearTownZ).toBeLessThanOrEqual(1);
    // 30 m in front of the threshold: kept
    const farTownZ = projectZ(worldOf(B, 0, 1.6, -30));
    expect(farTownZ).toBeGreaterThanOrEqual(-1);
    expect(farTownZ).toBeLessThanOrEqual(1);
  });

  test('crossedThreshold detects only valid near-to-far doorway crossings', () => {
    const w = 1.32;
    const h = 2.4;
    // Straight through
    expect(crossedThreshold(worldOf(A, 0, 0, -0.1), worldOf(A, 0, 0, 0.1), A, w, h)).toBe(true);
    // From far side back to near side
    expect(crossedThreshold(worldOf(A, 0, 0, 0.1), worldOf(A, 0, 0, -0.1), A, w, h)).toBe(false);
    // 0.1 m outside the doorway width
    expect(crossedThreshold(worldOf(A, w / 2 + 0.1, 0, -0.1), worldOf(A, w / 2 + 0.1, 0, 0.1), A, w, h)).toBe(false);
    // Walking parallel to the door
    expect(crossedThreshold(worldOf(A, -0.3, 0, -0.2), worldOf(A, 0.3, 0, -0.2), A, w, h)).toBe(false);
    // Feet above the doorway
    expect(crossedThreshold(worldOf(A, 0, h + 0.1, -0.1), worldOf(A, 0, h + 0.1, 0.1), A, w, h)).toBe(false);
    // Fast step (0.7 m in one frame: 7 m/s * 0.1 s)
    expect(crossedThreshold(worldOf(A, 0, 0, -0.35), worldOf(A, 0, 0, 0.35), A, w, h)).toBe(true);
  });
});
