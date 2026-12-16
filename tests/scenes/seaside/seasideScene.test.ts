import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { SEASIDE } from '../../../src/config';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import { PlayerController } from '../../../src/player/PlayerController';
import { SeasideScene } from '../../../src/scenes/seaside/SeasideScene';
import { createSeasideLayout } from '../../../src/scenes/seaside/layout';
import { walkPath } from '../../helpers/walkPath';
import { expectDisposesEverything, holdForward, makeCtx, sceneBudget, stageDurations } from '../../helpers/worldChecks';

beforeAll(async () => {
  await initPhysics();
});

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);

test('the player can walk from the return door to the plaza, the quay and the pier tip', async () => {
  const scene = new SeasideScene();
  await scene.load(makeCtx());
  const layout = createSeasideLayout(SEASIDE.seed);
  const player = new PlayerController(camera);
  player.attach(scene.physics, scene.getSpawn('magic-door'));

  for (const place of ['plaza', 'quay', 'pier'] as const) {
    const path = layout.paths[place];
    const end = walkPath(scene, player, camera, path);
    const goal = new THREE.Vector3(...path[path.length - 1]);
    expect(Math.hypot(end.x - goal.x, end.z - goal.z), place).toBeLessThan(1.0);
    expect(Math.abs(end.y - goal.y), `${place} y`).toBeLessThan(0.25);
  }

  player.detach();
  scene.dispose();
});

test('the quay railing holds a running, jumping player', async () => {
  const scene = new SeasideScene();
  await scene.load(makeCtx());
  const layout = createSeasideLayout(SEASIDE.seed);
  const quayY = layout.heightAt(12, -10.5);
  const player = new PlayerController(camera);
  // Stand near quay south edge facing -Z (toward the sea)
  player.attach(scene.physics, {
    position: new THREE.Vector3(12, quayY, -10.5),
    yaw: 0,
  });

  holdForward(scene, player, 5, (feet) => {
    expect(feet.y).toBeGreaterThanOrEqual(quayY - 0.15);
    expect(feet.z).toBeGreaterThanOrEqual(-12.2);
  });

  player.detach();
  scene.dispose();
});

test('the spawn is on the ground and not inside a collider', async () => {
  const scene = new SeasideScene();
  await scene.load(makeCtx());
  const spawn = scene.getSpawn('magic-door');
  const player = new PlayerController(camera);
  player.attach(scene.physics, spawn);

  const dt = 1 / 60;
  for (let i = 0; i < 120; i++) {
    player.update(dt, { forward: 0, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    scene.physics.step(dt);
  }
  expect(Math.abs(player.position.y - spawn.position.y)).toBeLessThan(0.05);
  expect(Math.hypot(player.position.x - spawn.position.x, player.position.z - spawn.position.z)).toBeLessThan(0.05);

  player.detach();
  scene.dispose();
});

test('stays within the draw-call and triangle budget', async () => {
  const scene = new SeasideScene();
  await scene.load(makeCtx());
  const { drawCalls, triangles, shadowLights } = sceneBudget(scene.scene);
  expect(shadowLights).toBe(1);
  expect(scene.surfaceAt(new THREE.Vector3())).toBeNull();
  expect(drawCalls).toBeLessThanOrEqual(SEASIDE.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(SEASIDE.maxTriangles);
  scene.dispose();
});

test('load yields between stages and no stage runs longer than 30 ms in tests', async () => {
  // Per-stage minimum over several runs after a warm-up, so scheduling spikes under parallel-worker load never flake
  const best = await stageDurations(() => new SeasideScene());
  expect(best.length - 1).toBeGreaterThanOrEqual(6);
  expect(Math.max(...best)).toBeLessThan(30);
});

test('dispose frees geometries, materials and the physics world', async () => {
  const scene = new SeasideScene();
  await scene.load(makeCtx());
  expectDisposesEverything(scene);
});

test('entering asks for the interior to be preloaded', async () => {
  const preloaded: string[] = [];
  const scene = new SeasideScene();
  await scene.load(makeCtx({ preload: (id) => preloaded.push(id) }));

  const pos = scene.getSpawn('magic-door').position.clone();
  scene.update({ dt: 1 / 60, elapsed: 1 / 60, player: pos, camera });
  scene.update({ dt: 1 / 60, elapsed: 2 / 60, player: pos, camera });
  expect(preloaded).toEqual(['interior']);

  scene.dispose();
});
