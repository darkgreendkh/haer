import * as THREE from 'three';
import { beforeAll, expect, test, vi } from 'vitest';
import type { SceneContext } from '../../src/core/GameScene';
import { initPhysics } from '../../src/physics/PhysicsWorld';
import { GrasslandScene } from '../../src/scenes/grassland/GrasslandScene';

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

test('update re-centres the shadow on the player', async () => {
  const gs = new GrasslandScene();
  await gs.load({ renderer: {}, camera } as unknown as SceneContext);
  gs.playerPosition.set(150, 0, 100);
  gs.update(0.016, 1);
  const sun = gs.scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight;
  expect(sun.target.position.distanceTo(gs.playerPosition)).toBeLessThan(0.2);
  gs.dispose();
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
