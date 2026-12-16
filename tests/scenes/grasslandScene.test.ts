import * as THREE from 'three';
import { beforeAll, expect, test, vi } from 'vitest';
import type { SceneContext } from '../../src/core/GameScene';
import { initPhysics } from '../../src/physics/PhysicsWorld';
import { GrasslandScene, heightAt } from '../../src/scenes/grassland/GrasslandScene';
import { castleState } from '../../src/scenes/grassland/castle/castleState';

beforeAll(async () => { await initPhysics(); });

const camera = new THREE.PerspectiveCamera();

test('physics throws before load()', () => {
  expect(() => new GrasslandScene().physics).toThrow(/before load/);
});

test('load ends with renderer.compileAsync and works without a renderer that has it', async () => {
  const gs = new GrasslandScene();
  const compileAsync = vi.fn(async () => {});
  await gs.load({ renderer: { compileAsync }, camera } as unknown as SceneContext);
  expect(compileAsync).toHaveBeenCalledWith(gs.scene, camera);
  gs.dispose();

  const gs2 = new GrasslandScene();
  await gs2.load({ renderer: {}, camera } as unknown as SceneContext);
  gs2.dispose();
});

test('a failing compileAsync does not fail load', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const gs = new GrasslandScene();
  await gs.load({ renderer: { compileAsync: async () => { throw new Error('ctx lost'); } }, camera } as unknown as SceneContext);
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
  gs.dispose();
});

test('update reads the player position from the frame context', async () => {
  const gs = new GrasslandScene();
  await gs.load({ renderer: {}, camera } as unknown as SceneContext);
  const playerPos = new THREE.Vector3(40, heightAt(40, 10), 10);
  gs.update({ dt: 0.016, elapsed: 1, player: playerPos, camera });
  const sun = gs.scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight;
  expect(sun.target.position.distanceTo(playerPos)).toBeLessThan(0.2);
  gs.dispose();
});

test('stillPose returns the castle view used by ?still=1', () => {
  const gs = new GrasslandScene();
  const pose = gs.stillPose();
  expect(pose.feet.y).toBeCloseTo(heightAt(pose.feet.x, pose.feet.z), 5);
  expect(pose.eye.y).toBeGreaterThan(pose.feet.y);
});

test('castle-exit spawn falls back to the default spawn when the castle is not docked', async () => {
  const prevDocked = castleState.docked;
  castleState.docked = false;
  const gs = new GrasslandScene();
  await gs.load({ renderer: {}, camera, renderTarget: null, goTo: () => {} } as unknown as SceneContext);
  const def = gs.getSpawn();
  const exit = gs.getSpawn('castle-exit');
  expect(exit.position.distanceTo(def.position)).toBeLessThan(1e-6);
  expect(exit.yaw).toBe(def.yaw);
  expect(gs.interactables).toContain(gs.castle!.door);
  expect(gs.interactables.some((it) => it.prompt() === '坐一会儿')).toBe(true);
  gs.dispose();
  castleState.docked = prevDocked;
});

test('dispose frees geometries, materials, lights and the physics world', async () => {
  const gs = new GrasslandScene();
  await gs.load({ renderer: {}, camera } as unknown as SceneContext);
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  let sun!: THREE.DirectionalLight;
  gs.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      geos.add(m.geometry);
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    }
    if ((o as THREE.DirectionalLight).isDirectionalLight) sun = o as THREE.DirectionalLight;
  });
  const phys = gs.physics;
  const geoDisposed = new Set<unknown>(), matDisposed = new Set<unknown>();
  for (const g of geos) g.addEventListener('dispose', () => geoDisposed.add(g));
  for (const m of mats) m.addEventListener('dispose', () => matDisposed.add(m));
  const sunSpy = vi.spyOn(sun, 'dispose');
  gs.dispose();
  expect(geos.size).toBeGreaterThan(50);
  expect(geoDisposed.size).toBe(geos.size);
  expect(matDisposed.size).toBe(mats.size);
  expect(sunSpy).toHaveBeenCalled();
  expect(phys.disposed).toBe(true);
});
