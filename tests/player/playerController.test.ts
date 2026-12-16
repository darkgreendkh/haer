import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { PhysicsWorld, initPhysics } from '../../src/physics/PhysicsWorld';
import { PlayerController } from '../../src/player/PlayerController';
import type { MoveInput } from '../../src/player/movement';

const DT = 1 / 60;
const IDLE: MoveInput = { forward: 0, right: 0, run: false, jump: false };
const FORWARD: MoveInput = { ...IDLE, forward: 1 };
const NO_LOOK = { dx: 0, dy: 0 };

beforeAll(async () => {
  await initPhysics();
});

function setup(spawn: THREE.Vector3, yaw = 0) {
  const physics = new PhysicsWorld();
  const camera = new THREE.PerspectiveCamera();
  const player = new PlayerController(camera);
  return { physics, camera, player, attach: () => player.attach(physics, { position: spawn, yaw }) };
}

function run(
  player: PlayerController, physics: PhysicsWorld, frames: number,
  input: MoveInput, enabled = true, look = NO_LOOK, onFrame?: () => void,
) {
  for (let n = 0; n < frames; n++) {
    player.update(DT, input, look, enabled);
    physics.step(DT);
    onFrame?.();
  }
}

test('walks forward on a box floor', () => {
  const { physics, player, attach } = setup(new THREE.Vector3(0, 1, 0));
  physics.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 0.5, 100));
  attach();
  run(player, physics, 120, FORWARD);
  // Calm strolling speed (2.8 m/s) with soft 0.24 s acceleration covers ~5.4 m over 2 s.
  expect(player.position.z).toBeGreaterThan(-6.0);
  expect(player.position.z).toBeLessThan(-5.0);
  expect(Math.abs(player.position.y - 0.5)).toBeLessThan(0.1);
  physics.dispose();
});

test('climbs 0.3 m stairs', () => {
  const { physics, player, attach } = setup(new THREE.Vector3(0, 0.5, 0));
  physics.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 0.5, 100));
  // 6 steps, each 0.3 high and 0.4 deep, rising toward -Z from z=-3; top is 0.5 + 1.8.
  for (let k = 1; k <= 6; k++) {
    const h = 0.3 * k;
    physics.addBox(new THREE.Vector3(0, 0.5 + h / 2, -3 - 0.4 * (k - 0.5)), new THREE.Vector3(2, h / 2, 0.2));
  }
  physics.addBox(new THREE.Vector3(0, 0.5 + 0.9, -8), new THREE.Vector3(2, 0.9, 3));
  attach();
  run(player, physics, 180, FORWARD);
  expect(player.position.y).toBeGreaterThan(1.8);
  physics.dispose();
});

test('blocked by boundary wall', () => {
  const { physics, player, attach } = setup(new THREE.Vector3(0, 1, 0));
  physics.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 0.5, 100));
  physics.addBoundaryWall(20, 10);
  attach();
  let maxDist = 0;
  run(player, physics, 600, { ...FORWARD, run: true }, true, NO_LOOK, () => {
    maxDist = Math.max(maxDist, Math.hypot(player.position.x, player.position.z));
  });
  expect(maxDist).toBeLessThan(20);
  expect(maxDist).toBeGreaterThan(18); // it really did walk up to the wall
  physics.dispose();
});

test('does not move when disabled', () => {
  const { physics, player, attach } = setup(new THREE.Vector3(0, 0.5, 0));
  physics.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 0.5, 100));
  attach();
  run(player, physics, 30, IDLE);
  const before = player.position.clone();
  const yaw = player.yaw;
  run(player, physics, 60, FORWARD, false, { dx: 100, dy: 0 });
  expect(player.position.x).toBeCloseTo(before.x, 3);
  expect(player.position.z).toBeCloseTo(before.z, 3);
  expect(player.yaw).toBe(yaw);
  physics.dispose();
});

test('disabled player still falls under gravity', () => {
  const { physics, player, attach } = setup(new THREE.Vector3(0, 5, 0));
  physics.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 0.5, 100));
  attach();
  run(player, physics, 120, FORWARD, false);
  expect(Math.abs(player.position.y - 0.5)).toBeLessThan(0.1);
  physics.dispose();
});

test('respawns when falling below -50', () => {
  const { physics, player, attach } = setup(new THREE.Vector3(0, 10, 0));
  attach();
  let minY = Infinity;
  let respawned = false;
  let rx = NaN;
  let rz = NaN;
  run(player, physics, 60 * 8, IDLE, true, NO_LOOK, () => {
    const y = player.position.y;
    minY = Math.min(minY, y);
    if (minY < -40 && y > 5 && !respawned) {
      respawned = true;
      rx = player.position.x;
      rz = player.position.z;
    }
  });
  expect(Math.abs(rx - 0)).toBeLessThan(0.1);
  expect(Math.abs(rz - 0)).toBeLessThan(0.1);
  expect(minY).toBeLessThan(-40);
  expect(respawned).toBe(true);
  physics.dispose();
});

test('teleport moves the player but keeps the respawn point', () => {
  const { physics, player, camera, attach } = setup(new THREE.Vector3(0, 10, 0));
  attach();
  player.teleport(new THREE.Vector3(20, 10, -5), 1);
  expect(player.position.toArray()).toEqual([20, 10, -5]);
  expect(player.yaw).toBe(1);
  expect(camera.position.x).toBe(20);
  let respawnedAt: THREE.Vector3 | null = null;
  let minY = Infinity;
  run(player, physics, 60 * 8, IDLE, true, NO_LOOK, () => {
    minY = Math.min(minY, player.position.y);
    if (minY < -40 && player.position.y > 5 && !respawnedAt) respawnedAt = player.position.clone();
  });
  expect(respawnedAt).not.toBeNull();
  expect(Math.hypot(respawnedAt!.x, respawnedAt!.z)).toBeLessThan(0.1); // original spawn, not the teleport spot
  physics.dispose();
});

test('look input changes yaw/camera when enabled; camera sits at eye height', () => {
  const { physics, camera, player, attach } = setup(new THREE.Vector3(0, 0.5, 0), 0.5);
  physics.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 0.5, 100));
  attach();
  expect(player.yaw).toBeCloseTo(0.5);
  run(player, physics, 60, IDLE);
  const y0 = player.yaw;
  run(player, physics, 1, IDLE, true, { dx: 100, dy: 0 });
  expect(player.yaw).toBeLessThan(y0);
  expect(camera.rotation.order).toBe('YXZ');
  expect(camera.position.y - player.position.y).toBeCloseTo(1.6, 3);
  physics.dispose();
});

test('re-attaching to a new world after the old one is disposed works', () => {
  const a = setup(new THREE.Vector3(0, 1, 0));
  a.physics.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 0.5, 100));
  a.attach();
  run(a.player, a.physics, 10, IDLE);
  a.physics.dispose();
  const b = new PhysicsWorld();
  b.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 0.5, 100));
  a.player.attach(b, { position: new THREE.Vector3(3, 1, 3), yaw: 0 });
  run(a.player, b, 60, IDLE);
  expect(a.player.position.x).toBeCloseTo(3, 2);
  expect(Math.abs(a.player.position.y - 0.5)).toBeLessThan(0.1);
  b.dispose();
});

test('sitting lowers eye height, allows looking around, tracks quiet minute, and stands up on movement (W4)', () => {
  const { physics, camera, player, attach } = setup(new THREE.Vector3(0, 0.5, 0));
  physics.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 0.5, 100));
  attach();
  const events: Array<{ sitting: boolean; seatId: string | null }> = [];
  let quietSeat: string | null = null;
  player.onSitChange = (e) => events.push(e);
  player.onQuietMinute = (id) => { quietSeat = id; };

  player.sit({
    id: 'test-bench',
    position: new THREE.Vector3(0, 0.96, -2),
    yaw: 0,
    standPosition: new THREE.Vector3(0, 0.5, -1),
  });
  expect(player.sitting).toBe(true);
  expect(events).toEqual([{ sitting: true, seatId: 'test-bench' }]);

  // Transition completes in ~0.65 s and camera rests at seated height (~0.96 + 0.72 = 1.68, below standing 0.5 + 1.6 = 2.1).
  run(player, physics, 50, IDLE);
  expect(camera.position.y).toBeCloseTo(0.96 + 0.72, 2);

  // Mouse look works while seated.
  run(player, physics, 2, IDLE, true, { dx: 100, dy: 0 });
  expect(player.yaw).toBeLessThan(0);

  // Time behind the pause veil does not count toward the quiet minute.
  for (let i = 0; i < 70; i++) player.update(1, IDLE, NO_LOOK, false);
  expect(player.quietSitting).toBe(false);
  expect(player.sitting).toBe(true);

  // Quiet minute triggers after 60 s seated.
  for (let i = 0; i < 61; i++) player.update(1, IDLE, NO_LOOK, true);
  expect(player.quietSitting).toBe(true);
  expect(quietSeat).toBe('test-bench');

  // Pressing a movement key stands back up cleanly.
  run(player, physics, 40, FORWARD);
  expect(player.sitting).toBe(false);
  expect(events[events.length - 1]).toEqual({ sitting: false, seatId: null });
  physics.dispose();
});
