import * as THREE from 'three';
import { beforeAll, expect, test, vi } from 'vitest';
import { SEASIDE } from '../../../src/config';
import type { SceneContext } from '../../../src/core/GameScene';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import { PlayerController } from '../../../src/player/PlayerController';
import { SeasideScene } from '../../../src/scenes/seaside/SeasideScene';
import { createSeasideLayout } from '../../../src/scenes/seaside/layout';
import { walkPath } from '../../helpers/walkPath';

beforeAll(async () => {
  await initPhysics();
});

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);

function makeCtx(overrides?: Partial<SceneContext>): SceneContext {
  return {
    renderer: {} as THREE.WebGLRenderer,
    camera,
    renderTarget: null,
    goTo: () => {},
    preload: () => {},
    isReady: () => false,
    release: () => {},
    has: () => false,
    yieldFrame: () => Promise.resolve(),
    ...overrides,
  };
}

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

  const dt = 1 / 60;
  for (let i = 0; i < 300; i++) {
    player.update(dt, { forward: 1, right: 0, run: true, jump: true }, { dx: 0, dy: 0 }, true);
    scene.physics.step(dt);
    expect(player.position.y).toBeGreaterThanOrEqual(quayY - 0.15);
    expect(player.position.z).toBeGreaterThanOrEqual(-12.2);
  }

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
  let drawCalls = 0;
  let triangles = 0;
  let shadowLights = 0;
  scene.scene.traverse((o) => {
    if ((o as THREE.Light).isLight && (o as THREE.Light).castShadow) shadowLights++;
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    drawCalls++;
    const idx = m.geometry.index;
    const count = idx ? idx.count : (m.geometry.getAttribute('position')?.count ?? 0);
    triangles += count / 3;
  });

  expect(shadowLights).toBe(1);
  expect(drawCalls).toBeLessThanOrEqual(SEASIDE.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(SEASIDE.maxTriangles);
  scene.dispose();
});

test('load yields between stages and no stage runs longer than 30 ms in tests', async () => {
  const measure = async (): Promise<number[]> => {
    const stamps: number[] = [performance.now()];
    const scene = new SeasideScene();
    await scene.load(makeCtx({
      yieldFrame: async () => {
        stamps.push(performance.now());
      },
    }));
    stamps.push(performance.now());
    scene.dispose();
    const out: number[] = [];
    for (let i = 1; i < stamps.length; i++) out.push(stamps[i] - stamps[i - 1]);
    return out;
  };

  // Run twice and take per-stage min so a single OS preemption spike under 55-worker load never flakes
  const a = await measure();
  const b = await measure();
  expect(a.length - 1).toBeGreaterThanOrEqual(6);
  const best = a.map((v, i) => Math.min(v, b[i]));
  expect(Math.max(...best)).toBeLessThan(30);
});

test('dispose frees geometries, materials and the physics world', async () => {
  const scene = new SeasideScene();
  await scene.load(makeCtx());
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  let dirLight: THREE.DirectionalLight | undefined;
  scene.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      geos.add(m.geometry);
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    }
    if ((o as THREE.DirectionalLight).isDirectionalLight) dirLight = o as THREE.DirectionalLight;
  });
  const phys = scene.physics;
  const geoDisposed = new Set<unknown>();
  const matDisposed = new Set<unknown>();
  for (const g of geos) g.addEventListener('dispose', () => geoDisposed.add(g));
  for (const m of mats) m.addEventListener('dispose', () => matDisposed.add(m));
  const lightSpy = dirLight ? vi.spyOn(dirLight, 'dispose') : undefined;

  scene.dispose();
  expect(geos.size).toBeGreaterThan(5);
  expect(geoDisposed.size).toBe(geos.size);
  expect(matDisposed.size).toBe(mats.size);
  if (lightSpy) expect(lightSpy).toHaveBeenCalled();
  expect(phys.disposed).toBe(true);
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
