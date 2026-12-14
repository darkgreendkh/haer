import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { PLAYER } from '../../src/config';
import { PhysicsWorld, initPhysics } from '../../src/physics/PhysicsWorld';
import { PlayerController } from '../../src/player/PlayerController';
import type { MoveInput } from '../../src/player/movement';

const DT = 1 / 60;
const IDLE: MoveInput = { forward: 0, right: 0, run: false, jump: false };
const JUMP: MoveInput = { ...IDLE, jump: true };

beforeAll(async () => {
  await initPhysics();
});

test('transfer keeps pitch and vertical speed, moves worlds, and uses the new respawn point', () => {
  const w1 = new PhysicsWorld();
  const w2 = new PhysicsWorld();
  w1.addBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(20, 0.5, 20));
  const bodiesBeforeAttach = w1.world.bodies.len();

  const camera = new THREE.PerspectiveCamera();
  const player = new PlayerController(camera);
  player.attach(w1, { position: new THREE.Vector3(0, 0.1, 0), yaw: 0 });

  // Settle on w1 floor
  for (let i = 0; i < 15; i++) {
    player.update(DT, IDLE, { dx: 0, dy: 0 }, true);
    w1.step(DT);
  }
  // Look up (negative dy pitches up) and jump
  player.update(DT, JUMP, { dx: 0, dy: -200 }, true);
  w1.step(DT);

  const pitchBefore = player.pitch;
  expect(pitchBefore).toBeGreaterThan(0.2);

  const at = { position: new THREE.Vector3(10, 5, 20), yaw: 1.2 };
  const respawn = { position: new THREE.Vector3(-4, 2, -8), yaw: 0.3 };
  player.transfer(w2, at, respawn);

  // Pitch unchanged, camera placed at `at` + eyeHeight, w1 no longer holds player's rigid body
  expect(player.pitch).toBeCloseTo(pitchBefore, 6);
  expect(camera.position.x).toBeCloseTo(at.position.x, 5);
  expect(camera.position.y).toBeCloseTo(at.position.y + PLAYER.eyeHeight, 5);
  expect(camera.position.z).toBeCloseTo(at.position.z, 5);
  expect(w1.world.bodies.len()).toBe(bodiesBeforeAttach);

  // Next frame continues rising from the carried vertical velocity
  const yAfterTransfer = player.position.y;
  player.update(DT, IDLE, { dx: 0, dy: 0 }, true);
  w2.step(DT);
  expect(player.position.y).toBeGreaterThan(yAfterTransfer);

  // Falling out of w2 (no floor) respawns at `respawn`, not `at`
  let minY = Infinity;
  let respawnedAt: THREE.Vector3 | null = null;
  for (let i = 0; i < 60 * 8; i++) {
    player.update(DT, IDLE, { dx: 0, dy: 0 }, true);
    w2.step(DT);
    minY = Math.min(minY, player.position.y);
    if (minY < -40 && player.position.y > 0 && !respawnedAt) {
      respawnedAt = player.position.clone();
    }
  }
  expect(respawnedAt).not.toBeNull();
  expect(respawnedAt!.x).toBeCloseTo(respawn.position.x, 2);
  expect(respawnedAt!.z).toBeCloseTo(respawn.position.z, 2);

  w1.dispose();
  w2.dispose();
});
