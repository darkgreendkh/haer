import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { PLAYER, WORLD } from '../../src/config';
import { mulberry32 } from '../../src/core/random';
import { PhysicsWorld, initPhysics } from '../../src/physics/PhysicsWorld';
import { castleRoute } from '../../src/scenes/grassland/castle/route';
import { buildTerrainMesh, createHeightFn, sampleHeightGrid } from '../../src/scenes/grassland/terrain';

beforeAll(async () => {
  await initPhysics();
});

const h = createHeightFn(1213);

test('deterministic', () => {
  expect(createHeightFn(1213)(12.3, -45.6)).toBe(h(12.3, -45.6));
});

test('different seeds differ', () => {
  expect(createHeightFn(7)(100, 100)).not.toBe(h(100, 100));
});

test('spawn pad is flat', () => {
  for (const [x, z] of [[0, 0], [5, 5], [-10, 3]]) expect(Math.abs(h(x, z))).toBeLessThan(0.5);
});

test('the castle walkway is gentle', () => {
  const hh = createHeightFn(WORLD.seed);
  for (let s = 0; s < castleRoute.length; s += 1) {
    const p = castleRoute.pointAt(s), q = castleRoute.pointAt(s + 1);
    expect(Math.abs(hh(q.x, q.z) - hh(p.x, p.z))).toBeLessThan(Math.tan((8 * Math.PI) / 180));
    expect(Math.abs(hh(p.x, p.z))).toBeLessThan(2.5);
  }
});

test('terrain has real relief in the playable area', () => {
  let min = Infinity;
  let max = -Infinity;
  for (let x = -250; x <= 250; x += 10) {
    for (let z = -250; z <= 250; z += 10) {
      if (Math.hypot(x, z) > 250) continue;
      const y = h(x, z);
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
  }
  expect(max - min).toBeGreaterThan(4);
  expect(Math.max(Math.abs(min), Math.abs(max))).toBeLessThan(10);
});

test('distant hills rise above playable area', () => {
  expect(h(480, 0) - h(200, 0)).toBeGreaterThan(20);
  expect(h(0, 480) - h(0, 200)).toBeGreaterThan(20);
});

test('walkable slopes inside playable area', () => {
  const rand = mulberry32(1);
  const limit = Math.tan((40 * Math.PI) / 180);
  for (let n = 0; n < 2000; n++) {
    const r = Math.sqrt(rand()) * WORLD.playableRadius;
    const a = rand() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    expect(Math.abs(h(x + 1, z) - h(x, z))).toBeLessThan(limit);
    expect(Math.abs(h(x, z + 1) - h(x, z))).toBeLessThan(limit);
  }
});

test('grid layout matches heightFn (k = i * samples + j; i -> x, j -> z)', () => {
  const samples = 5;
  const size = 8;
  const grid = sampleHeightGrid(h, size, samples);
  expect(grid.length).toBe(samples * samples);
  for (let k = 0; k < grid.length; k++) {
    const i = Math.floor(k / samples);
    const j = k % samples;
    const x = -size / 2 + (i * size) / (samples - 1);
    const z = -size / 2 + (j * size) / (samples - 1);
    expect(grid[k]).toBeCloseTo(h(x, z), 5);
  }
  // Asymmetric check so a transposed layout cannot pass: compare against a fn depending on x only.
  const gx = sampleHeightGrid((x) => x, size, samples);
  expect(gx[1 * samples + 0]).toBeCloseTo(-2, 5);
  expect(gx[0 * samples + 1]).toBeCloseTo(-4, 5);
});

test('physics castRayDown over the real terrain matches heightAt', () => {
  const pw = new PhysicsWorld();
  pw.addHeightfield(sampleHeightGrid(h, WORLD.terrainSize, WORLD.terrainSegments + 1), WORLD.terrainSegments + 1, WORLD.terrainSize);
  for (const [x, z] of [[0, 0], [50, -120], [-180, 90], [220, 220], [-40, 150]]) {
    const y = pw.castRayDown(x, z, 200);
    expect(y).not.toBeNull();
    expect(Math.abs((y as number) - h(x, z))).toBeLessThan(0.1);
  }
  pw.dispose();
});

test('terrain mesh has vertex colours and matches heightFn', () => {
  const mesh = buildTerrainMesh(h, 100, 10, new THREE.MeshLambertMaterial({ vertexColors: true }));
  const pos = mesh.geometry.getAttribute('position');
  expect(mesh.geometry.getAttribute('color').count).toBe(pos.count);
  expect(pos.count).toBe(11 * 11);
  for (let n = 0; n < pos.count; n++) {
    expect(pos.getY(n)).toBeCloseTo(h(pos.getX(n), pos.getZ(n)), 4);
  }
});

test('the boundary wall stands on ground too steep to climb', () => {
  const limit = Math.tan((PLAYER.maxSlopeDeg * Math.PI) / 180);
  let min = Infinity;
  for (let k = 0; k < 360; k += 3) {
    const a = (k * Math.PI) / 180;
    const radial = (r: number) => h(Math.cos(a) * r, Math.sin(a) * r);
    // Radial slope over the last 10 m before the wall.
    const slope = (radial(WORLD.wallRadius) - radial(WORLD.wallRadius - 10)) / 10;
    min = Math.min(min, slope);
  }
  expect(min).toBeGreaterThan(limit);
});
