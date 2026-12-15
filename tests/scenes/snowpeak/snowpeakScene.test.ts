import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { SNOWPEAK } from '../../../src/config';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import { PlayerController } from '../../../src/player/PlayerController';
import { SnowpeakScene } from '../../../src/scenes/snowpeak/SnowpeakScene';
import { createSnowpeakLayout } from '../../../src/scenes/snowpeak/layout';
import { walkPath } from '../../helpers/walkPath';
import { expectDisposesEverything, holdForward, makeCtx, sceneBudget, stageDurations } from '../../helpers/worldChecks';

beforeAll(async () => {
  await initPhysics();
});

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
const layout = createSnowpeakLayout(SNOWPEAK.seed);
const DT = 1 / 60;

function findObject(root: THREE.Object3D, name: string): THREE.Object3D {
  const o = root.getObjectByName(name);
  if (!o) throw new Error(`no object named ${name}`);
  return o;
}

/** Point-in-polygon test against the closed railing loop in XZ. */
function insideRailings(x: number, z: number): boolean {
  let inside = false;
  for (const [[x0, z0], [x1, z1]] of layout.railings) {
    if ((z0 > z) !== (z1 > z)) {
      const xCross = x0 + ((z - z0) * (x1 - x0)) / (z1 - z0);
      if (x < xCross) inside = !inside;
    }
  }
  return inside;
}

test('the player can walk from the hut to the summit, the cairn, the ledge and the sled slope', async () => {
  const scene = new SnowpeakScene();
  await scene.load(makeCtx());
  const player = new PlayerController(camera);
  player.attach(scene.physics, scene.getSpawn('magic-door'));

  for (const place of ['summit', 'cairn', 'ledge', 'sled'] as const) {
    const path = layout.paths[place];
    const end = walkPath(scene, player, camera, path);
    const goal = new THREE.Vector3(...path[path.length - 1]);
    expect(Math.hypot(end.x - goal.x, end.z - goal.z), place).toBeLessThan(1.0);
    expect(Math.abs(end.y - goal.y), `${place} y`).toBeLessThan(0.35);
  }

  player.detach();
  scene.dispose();
});

test('the cliff railings hold a running, jumping player', async () => {
  const scene = new SnowpeakScene();
  await scene.load(makeCtx());
  const player = new PlayerController(camera);
  player.attach(scene.physics, scene.getSpawn('magic-door'));

  // yaw = 0 faces -Z (south); yaw = -PI/2 faces +X (east); yaw = +PI/2 faces -X (west).
  const starts: Array<[string, number, number, number]> = [
    ['east cliff', 18, 10, -Math.PI / 2],
    ['west cliff', -18, -14, Math.PI / 2],
    ['south overlook', 0, -50, 0],
  ];
  for (const [name, x, z, yaw] of starts) {
    expect(insideRailings(x, z), `${name} start inside railings`).toBe(true);
    player.teleport(new THREE.Vector3(x, layout.heightAt(x, z), z), yaw);
    holdForward(scene, player, 5, (feet) => {
      expect(feet.y, `${name}: feet fell to ${feet.y.toFixed(2)}`).toBeGreaterThanOrEqual(layout.heightAt(feet.x, feet.z) - 0.2);
      expect(insideRailings(feet.x, feet.z), `${name}: crossed railing at (${feet.x.toFixed(2)}, ${feet.z.toFixed(2)})`).toBe(true);
    });
  }

  player.detach();
  scene.dispose();
});

test('the cliff railings and the boundary wall are invisible guards that never occlude interaction', async () => {
  const scene = new SnowpeakScene();
  await scene.load(makeCtx());
  const east = { x: 1, y: 0, z: 0 };
  // Across the ridge at head height: the east railing stops the ray, an interaction ray passes through it.
  const head = { x: 0, y: layout.heightAt(0, 0) + 1.5, z: 0 };
  expect(scene.physics.castRay(head, east, 200)).not.toBeNull();
  expect(scene.physics.castRay(head, east, 200, { throughGuards: true })).toBeNull();
  // High over the railings only the boundary wall is in the way.
  const high = { x: 0, y: 30, z: 0 };
  expect(scene.physics.castRay(high, east, 200)).not.toBeNull();
  expect(scene.physics.castRay(high, east, 200, { throughGuards: true })).toBeNull();
  scene.dispose();
});

test('the spawn is on the ground and not inside a collider', async () => {
  const scene = new SnowpeakScene();
  await scene.load(makeCtx());
  const spawn = scene.getSpawn('magic-door');
  expect(spawn.yaw).toBe(0);
  const player = new PlayerController(camera);
  player.attach(scene.physics, spawn);
  for (let i = 0; i < 120; i++) {
    player.update(DT, { forward: 0, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    scene.physics.step(DT);
  }
  expect(Math.abs(player.position.y - spawn.position.y)).toBeLessThan(0.05);
  expect(Math.hypot(player.position.x - spawn.position.x, player.position.z - spawn.position.z)).toBeLessThan(0.05);
  const ground = scene.physics.castRayDown(spawn.position.x, spawn.position.z, spawn.position.y + 1.5);
  expect(ground).not.toBeNull();
  player.detach();
  scene.dispose();
});

test('stays within the draw-call and triangle budget with one shadow-casting light', async () => {
  const scene = new SnowpeakScene();
  await scene.load(makeCtx());
  const { drawCalls, triangles, shadowLights } = sceneBudget(scene.scene);
  expect(shadowLights).toBe(1);
  expect(drawCalls).toBeLessThanOrEqual(SNOWPEAK.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(SNOWPEAK.maxTriangles);

  let key: THREE.DirectionalLight | undefined;
  let hemi: THREE.HemisphereLight | undefined;
  scene.scene.traverse((o) => {
    if ((o as THREE.DirectionalLight).isDirectionalLight) key = o as THREE.DirectionalLight;
    if ((o as THREE.HemisphereLight).isHemisphereLight) hemi = o as THREE.HemisphereLight;
  });
  expect(key!.color.getHex()).toBe(0xfff6ea);
  expect(key!.intensity).toBe(4.2);
  expect(hemi!.color.getHex()).toBe(0xcfe0ff);
  expect(hemi!.groundColor.getHex()).toBe(0x9aa6b8);
  expect(hemi!.intensity).toBe(0.8);

  const sky = findObject(scene.scene, 'sky') as THREE.Mesh;
  const su = (sky.material as THREE.ShaderMaterial).uniforms;
  expect((su.uHorizon.value as THREE.Color).getHex()).toBe(0xdfe9f2);
  expect((su.uZenith.value as THREE.Color).getHex()).toBe(0x3f78c0);
  expect(su.uWash.value).toBe(0.8);

  for (const name of ['sky', 'snowpeak-cloudsea', 'snowpeak-distant-peaks', 'snowpeak-drift', 'snowpeak-prayer-flags']) {
    expect(findObject(scene.scene, name).frustumCulled, name).toBe(false);
  }
  const clouds = findObject(scene.scene, 'clouds');
  clouds.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) expect(o.frustumCulled, 'cloud puff frustumCulled').toBe(false);
  });
  scene.dispose();
});

test('load yields between stages and no stage runs longer than 30 ms in tests', async () => {
  const best = await stageDurations(() => new SnowpeakScene());
  expect(best.length - 1).toBeGreaterThanOrEqual(8);
  expect(Math.max(...best)).toBeLessThan(30);
});

test('dispose frees geometries, materials and the physics world', async () => {
  const scene = new SnowpeakScene();
  await scene.load(makeCtx());
  expectDisposesEverything(scene);
});
