import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, test } from 'vitest';
import { PhysicsWorld, initPhysics } from '../../src/physics/PhysicsWorld';

beforeAll(async () => {
  await initPhysics();
});

test('initPhysics returns the same promise on repeated calls', () => {
  expect(initPhysics()).toBe(initPhysics());
});

test('heightfield ray hits match input heights (index k = i * samples + j; i -> x, j -> z)', () => {
  const samples = 33;
  const size = 64;
  const heights = new Float32Array(samples * samples);
  for (let k = 0; k < heights.length; k++) heights[k] = 0.1 * (k % samples);
  const pw = new PhysicsWorld();
  pw.addHeightfield(heights, samples, size);
  const cell = size / (samples - 1);
  for (const [i, j] of [[0, 0], [32, 0], [0, 32], [32, 32], [5, 20], [20, 5], [16, 16], [31, 3]]) {
    const x = -size / 2 + i * cell;
    const z = -size / 2 + j * cell;
    const y = pw.castRayDown(x, z, 50);
    expect(y, `i=${i} j=${j}`).not.toBeNull();
    expect(Math.abs((y as number) - heights[i * samples + j])).toBeLessThan(0.05);
  }
  pw.dispose();
});

test('heightfield x direction: heights[k] = 0.1 * floor(k / samples) rises with +x', () => {
  const samples = 17;
  const size = 32;
  const heights = new Float32Array(samples * samples);
  for (let k = 0; k < heights.length; k++) heights[k] = 0.1 * Math.floor(k / samples);
  const pw = new PhysicsWorld();
  pw.addHeightfield(heights, samples, size);
  const cell = size / (samples - 1);
  for (const [i, j] of [[0, 4], [16, 4], [3, 15], [12, 1]]) {
    const y = pw.castRayDown(-size / 2 + i * cell, -size / 2 + j * cell, 50);
    expect(Math.abs((y as number) - 0.1 * i), `i=${i} j=${j}`).toBeLessThan(0.05);
  }
  pw.dispose();
});

test('castRayDown misses outside geometry and hits a box top', () => {
  const pw = new PhysicsWorld();
  pw.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0.5, 1));
  expect(pw.castRayDown(0, 0, 10)).toBeCloseTo(0.5, 2);
  expect(pw.castRayDown(5, 5, 10)).toBeNull();
  pw.dispose();
});

test('castRayDown does not advance a body with a pending kinematic move, and ignores the excluded (player) collider', () => {
  const pw = new PhysicsWorld();
  const body = pw.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 5, 0));
  const ball = pw.world.createCollider(RAPIER.ColliderDesc.ball(0.5), body);
  pw.excludeFromRays(ball);
  pw.step(1 / 60);
  body.setNextKinematicTranslation({ x: 3, y: 5, z: 0 });
  pw.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0.5, 1));
  expect(pw.castRayDown(0, 0, 10)).toBeCloseTo(0.5, 2); // the excluded ball above the box is skipped
  expect(body.translation().x).toBe(0);
  expect(body.translation().y).toBe(5);
  pw.step(1 / 60); // the pending move still applies on the real step
  expect(body.translation().x).toBeCloseTo(3, 3);
  pw.dispose();
});

test('castRayDown hits a box on a kinematic body and follows it when the body moves', () => {
  const pw = new PhysicsWorld();
  pw.addBox(new THREE.Vector3(0, 0, 0), new THREE.Vector3(50, 0.5, 50));
  const body = pw.addKinematicBody({ x: 0, y: 3, z: 0 });
  pw.addBoxTo(body, { x: 0, y: 0, z: 0 }, { x: 1, y: 0.25, z: 1 });
  expect(pw.castRayDown(0, 0, 10)).toBeCloseTo(3.25, 2); // the kinematic box, not the floor below
  body.setNextKinematicTranslation({ x: 10, y: 3, z: 0 });
  pw.step(1 / 60);
  expect(pw.castRayDown(0, 0, 10)).toBeCloseTo(0.5, 2);
  expect(pw.castRayDown(10, 0, 10)).toBeCloseTo(3.25, 2);
  const cap = pw.addCapsuleTo(body, 1, 0.3, { x: 5, y: 0, z: 0 });
  expect(pw.castRayDown(15, 0, 10)).toBeCloseTo(3 + 1.3, 2);
  pw.removeCollider(cap);
  expect(pw.castRayDown(15, 0, 10)).toBeCloseTo(0.5, 2);
  pw.removeBody(body);
  expect(pw.castRayDown(10, 0, 10)).toBeCloseTo(0.5, 2);
  pw.dispose();
});

test('dispose marks the world as disposed', () => {
  const pw = new PhysicsWorld();
  expect(pw.disposed).toBe(false);
  pw.dispose();
  expect(pw.disposed).toBe(true);
});

test('castRay hits a box in an arbitrary direction and excludes the player collider', () => {
  const pw = new PhysicsWorld();
  pw.addBox({ x: 0, y: 0, z: -2 }, { x: 1, y: 1, z: 0.1 });
  expect(pw.castRay({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 5)).toBeCloseTo(1.9, 2);
  expect(pw.castRay({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 1.0)).toBeNull();
  expect(pw.castRay({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 5)).toBeNull();

  const body = pw.addKinematicBody({ x: 0, y: 0, z: -0.5 });
  const col = pw.addBoxTo(body, { x: 0, y: 0, z: 0 }, { x: 0.3, y: 0.3, z: 0.1 });
  pw.excludeFromRays(col);
  expect(pw.castRay({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 5)).toBeCloseTo(1.9, 2);
  pw.dispose();
});

test('guard boxes stop ordinary rays and down rays; only throughGuards rays pass them', () => {
  const physics = new PhysicsWorld();
  physics.addBox({ x: 0, y: 0, z: -2 }, { x: 1, y: 1, z: 0.1 }, 0, 0, { guard: true });
  physics.addBox({ x: 0, y: 0, z: -5 }, { x: 1, y: 1, z: 0.1 });
  const origin = { x: 0, y: 0, z: 0 };
  const dir = { x: 0, y: 0, z: -1 };
  expect(physics.castRay(origin, dir, 10)).toBeCloseTo(1.9, 3);
  expect(physics.castRay(origin, dir, 10, { throughGuards: true })).toBeCloseTo(4.9, 3);
  expect(physics.castRayDown(0, -2, 10)).toBeCloseTo(1, 3);
  physics.dispose();
});
