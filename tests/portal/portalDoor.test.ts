import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { PORTAL } from '../../src/config';
import { PhysicsWorld, initPhysics } from '../../src/physics/PhysicsWorld';
import { PortalDoor } from '../../src/portal/PortalDoor';

beforeAll(async () => {
  await initPhysics();
});

function makeDoor(physics: PhysicsWorld, opts?: {
  ready?: () => boolean;
  target?: () => { sceneId: string; portalId: string } | null;
}) {
  return new PortalDoor({
    id: 'magic-door',
    anchor: { position: [0, 0, 0], rotY: 0 },
    physics,
    target: opts?.target ?? (() => ({ sceneId: 'seaside', portalId: 'magic-door' })),
    ready: opts?.ready ?? (() => true),
    preparingPrompt: '门后的世界正在准备…',
    leafColor: 0x523520,
    frameColor: 0xc99c47,
  });
}

test('the door opens only when the far side is ready', () => {
  const physics = new PhysicsWorld();
  let isReady = false;
  const door = makeDoor(physics, { ready: () => isReady });
  const farPlayer = new THREE.Vector3(0, 0, -2);

  expect(door.interactable.prompt()).toBe('门后的世界正在准备…');
  door.interactable.interact();
  door.update(PORTAL.openTime, farPlayer);
  expect(door.openness).toBe(0);

  isReady = true;
  expect(door.interactable.prompt()).toBe('推开门');
  door.interactable.interact();
  door.update(PORTAL.openTime + 0.05, farPlayer);
  expect(door.openness).toBe(1);
  expect(door.interactable.prompt()).toBe('关上门');

  door.dispose();
  physics.dispose();
});

test('the shut collider blocks only a fully closed door', () => {
  const physics = new PhysicsWorld();
  const door = makeDoor(physics);
  const farPlayer = new THREE.Vector3(0, 0, -2);
  const rayOrigin = { x: 0, y: 1.2, z: -0.6 };
  const rayDir = { x: 0, y: 0, z: 1 };
  const rayLen = 1.0;

  // Fully closed -> blocked
  physics.step(1 / 60);
  expect(physics.castRay(rayOrigin, rayDir, rayLen)).not.toBeNull();

  // Half open -> unblocked
  door.interactable.interact();
  door.update(PORTAL.openTime * 0.5, farPlayer);
  physics.step(1 / 60);
  expect(door.openness).toBeGreaterThan(0);
  expect(door.openness).toBeLessThan(1);
  expect(physics.castRay(rayOrigin, rayDir, rayLen)).toBeNull();

  // Fully open -> unblocked
  door.update(PORTAL.openTime, farPlayer);
  physics.step(1 / 60);
  expect(door.openness).toBe(1);
  expect(physics.castRay(rayOrigin, rayDir, rayLen)).toBeNull();

  // Close back fully -> blocked again
  door.interactable.interact();
  door.update(PORTAL.openTime + 0.05, farPlayer);
  physics.step(1 / 60);
  expect(door.openness).toBe(0);
  expect(physics.castRay(rayOrigin, rayDir, rayLen)).not.toBeNull();

  door.dispose();
  physics.dispose();
});

test('the door cannot be closed while the player stands in the doorway', () => {
  const physics = new PhysicsWorld();
  const door = makeDoor(physics);
  const farPlayer = new THREE.Vector3(0, 0, -2);

  door.interactable.interact();
  door.update(PORTAL.openTime + 0.05, farPlayer);
  expect(door.openness).toBe(1);

  // Standing 0.3 m from the threshold (< PORTAL.closeClearance)
  const nearPlayer = new THREE.Vector3(0, 0, -0.3);
  door.update(1 / 60, nearPlayer);
  expect(door.interactable.prompt()).toBeNull();
  door.interactable.interact();
  door.update(PORTAL.openTime, nearPlayer);
  expect(door.openness).toBe(1);

  // Stepping back 1.0 m (>= PORTAL.closeClearance)
  const awayPlayer = new THREE.Vector3(0, 0, -1.0);
  door.update(1 / 60, awayPlayer);
  expect(door.interactable.prompt()).toBe('关上门');
  door.interactable.interact();
  door.update(PORTAL.openTime + 0.05, awayPlayer);
  expect(door.openness).toBe(0);

  door.dispose();
  physics.dispose();
});

test('mirror snaps the door without starting a transition', () => {
  const physics = new PhysicsWorld();
  const door = makeDoor(physics);
  const farPlayer = new THREE.Vector3(0, 0, -2);

  door.mirror(0.6);
  expect(door.openness).toBeCloseTo(0.6, 6);
  door.update(0.5, farPlayer);
  expect(door.openness).toBeCloseTo(0.6, 6);

  door.dispose();
  physics.dispose();
});

test('every mesh of the door owns its material', () => {
  const physics = new PhysicsWorld();
  const door = makeDoor(physics);
  const seen = new Map<THREE.Material, THREE.Mesh>();

  door.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name === 'outline') return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const prev = seen.get(mat);
      expect(prev === undefined || prev === m, `material shared between ${prev?.name} and ${m.name}`).toBe(true);
      seen.set(mat, m);
    }
  });
  expect(seen.size).toBeGreaterThanOrEqual(3); // frame, leaf, surface

  door.dispose();
  physics.dispose();
});

test('a door whose target is null shows no prompt and does not open', () => {
  const physics = new PhysicsWorld();
  const door = makeDoor(physics, { target: () => null });
  const farPlayer = new THREE.Vector3(0, 0, -2);

  expect(door.interactable.prompt()).toBeNull();
  door.interactable.interact();
  door.update(PORTAL.openTime + 0.05, farPlayer);
  expect(door.openness).toBe(0);

  door.dispose();
  physics.dispose();
});
