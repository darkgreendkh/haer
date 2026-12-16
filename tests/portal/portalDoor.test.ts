import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { PLAYER, PORTAL } from '../../src/config';
import { PhysicsWorld, initPhysics } from '../../src/physics/PhysicsWorld';
import { PlayerController } from '../../src/player/PlayerController';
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

test('walking into the doorway while the door closes never traps the player', () => {
  // Press "close" from just outside the clearance and keep walking in: the door must not shut its collider onto them.
  const DT = 1 / 60;
  // The shut box spans local z in [-D/2 - 0.08, -D/2 + 0.08]; a capsule overlaps it within its radius of either face.
  const boxNear = -PORTAL.wallDepth / 2 - 0.08 - PLAYER.capsuleRadius + 0.02;
  const boxFar = -PORTAL.wallDepth / 2 + 0.08 + PLAYER.capsuleRadius - 0.02;
  // Starts that reach the doorway just as the swing ends (openTime at walking pace).
  for (const start of [-0.2, 0, 0.2, 0.4].map((d) => PORTAL.openTime * PLAYER.walkSpeed + d)) {
    const physics = new PhysicsWorld();
    physics.addBox({ x: 0, y: -0.25, z: 0 }, { x: 10, y: 0.25, z: 10 });
    const door = makeDoor(physics);
    const player = new PlayerController(new THREE.PerspectiveCamera());
    // yaw = PI faces +Z, from the scene side towards the threshold.
    player.attach(physics, { position: new THREE.Vector3(0, 0, -start), yaw: Math.PI });
    const still = { forward: 0, right: 0, run: false, jump: false };
    const walk = { forward: 1, right: 0, run: false, jump: false };
    const frame = (input: typeof still) => {
      player.update(DT, input, { dx: 0, dy: 0 }, true);
      door.update(DT, player.position);
      physics.step(DT);
    };
    door.update(DT, player.position);
    door.interactable.interact();
    for (let i = 0; i < Math.round((PORTAL.openTime + 0.1) / DT); i++) frame(still);
    expect(door.openness).toBe(1);
    expect(door.interactable.prompt(), `close offered from ${start.toFixed(2)} m`).toBe('关上门');
    door.interactable.interact();
    for (let i = 0; i < Math.round(2 / DT) && player.position.z < 0.6; i++) {
      frame(walk);
      const blocked = physics.castRay({ x: 0, y: 1.2, z: -1.2 }, { x: 0, y: 0, z: 1 }, 1.5) !== null;
      if (blocked) {
        const z = player.position.z;
        expect(z <= boxNear || z >= boxFar, `inside the active shut box from ${start.toFixed(2)} m at z=${z.toFixed(2)}`).toBe(true);
      }
    }
    expect(player.position.z, `walked through from ${start.toFixed(2)} m`).toBeGreaterThanOrEqual(0.6);
    // The door swung back open for them.
    expect(door.isOpen).toBe(true);
    player.detach();
    door.dispose();
    physics.dispose();
  }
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

test('hideLeafWhenOpen: the leaf shows only while shut, and cannot be picked while hidden', async () => {
  await initPhysics();
  const physics = new PhysicsWorld();
  const door = new PortalDoor({
    id: 'd',
    anchor: { position: [0, 0, 0], rotY: 0 },
    physics,
    target: () => ({ sceneId: 'x', portalId: 'd' }),
    ready: () => true,
    preparingPrompt: '',
    leafColor: 0x523520,
    frameColor: 0xc99c47,
    hideLeafWhenOpen: true,
  });
  const pivot = door.group.getObjectByName('portal-door-leaf-pivot')!;
  door.update(0, new THREE.Vector3(0, 0, -5));
  expect(pivot.visible).toBe(true);
  door.interactable.interact();
  door.update(0.1, new THREE.Vector3(0, 0, -5));
  expect(pivot.visible).toBe(false);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 1, -5), new THREE.Vector3(0, 0, 1));
  door.group.updateMatrixWorld(true);
  const hits = ray.intersectObject(pivot, true);
  expect(hits).toHaveLength(0);
  door.dispose();
  physics.dispose();
});
