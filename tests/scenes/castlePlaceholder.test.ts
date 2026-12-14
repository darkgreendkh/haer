import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { PhysicsWorld, initPhysics } from '../../src/physics/PhysicsWorld';
import { PlayerController } from '../../src/player/PlayerController';
import { createCastlePlaceholder } from '../../src/scenes/grassland/castlePlaceholder';

beforeAll(async () => {
  await initPhysics();
});

function walkFrom(x: number, z: number, seconds: number): THREE.Vector3 {
  const physics = new PhysicsWorld();
  physics.addBox({ x: 0, y: -1, z: 0 }, { x: 200, y: 1, z: 200 });
  const castle = createCastlePlaceholder(() => 0);
  for (const c of castle.colliders) physics.addBox(c.center, c.halfExtents, c.rotationY ?? 0, c.tiltX ?? 0);
  const player = new PlayerController(new THREE.PerspectiveCamera());
  player.attach(physics, { position: new THREE.Vector3(x, 0, z), yaw: 0 });
  const input = { forward: 1, right: 0, run: false, jump: false };
  for (let n = 0; n < seconds * 60; n++) {
    player.update(1 / 60, input, { dx: 0, dy: 0 }, true);
    physics.step(1 / 60);
  }
  const p = player.position.clone();
  physics.dispose();
  return p;
}

test('castle is about 20 m tall', () => {
  const { colliders } = createCastlePlaceholder(() => 0);
  const top = Math.max(...colliders.map((c) => c.center.y + c.halfExtents.y));
  expect(top).toBeGreaterThan(18);
  expect(top).toBeLessThan(24);
});

test('player walks up the 6 stairs onto the 1.8 m platform', () => {
  const p = walkFrom(0, -34, 4);
  expect(p.y).toBeGreaterThan(1.75);
  expect(p.y).toBeLessThan(1.85);
});

test('player walks up the 20 degree ramp', () => {
  const p = walkFrom(14, -28, 3.2);
  expect(p.y).toBeGreaterThan(2.6);
});
