import * as THREE from 'three';
import { expect, test } from 'vitest';
import { GRASS } from '../../src/config';
import { LOAD_RADIUS, bladeTransformsForChunk, chunksInRadius, createGrassField } from '../../src/scenes/grassland/grass';
import { createHeightFn } from '../../src/scenes/grassland/terrain';

const heightAt = createHeightFn(1213);
const BLADES = GRASS.bladesPerM2 * GRASS.chunkSize ** 2;

test('chunksInRadius covers the player chunk and is bounded', () => {
  const keys = chunksInRadius(0, 0, 50, 16);
  expect(keys).toContain('0,0');
  expect(keys.length).toBeLessThanOrEqual(Math.ceil((2 * 50 / 16 + 2) ** 2));
  for (const k of keys) { const [i, j] = k.split(',').map(Number);
    expect(Math.hypot((i + 0.5) * 16, (j + 0.5) * 16)).toBeLessThanOrEqual(50 + 16 * Math.SQRT2); }
});

test('chunksInRadius shifts with player', () => {
  expect(chunksInRadius(1000, 0, 50, 16)).not.toContain('0,0');
});

test('chunksInRadius returns exactly the chunks whose centre is within the radius', () => {
  const keys = new Set(chunksInRadius(-37, 12, 40, 16));
  for (let i = -10; i <= 10; i++) {
    for (let j = -10; j <= 10; j++) {
      const inside = Math.hypot((i + 0.5) * 16 + 37, (j + 0.5) * 16 - 12) <= 40;
      expect(keys.has(`${i},${j}`)).toBe(inside);
    }
  }
});

test('the same chunk key always produces the same blade transforms', () => {
  const a = bladeTransformsForChunk(3, -2, 1213, 500, heightAt);
  const b = bladeTransformsForChunk(3, -2, 1213, 500, heightAt);
  expect(b.matrices).toEqual(a.matrices);
  expect(b.colors).toEqual(a.colors);
  expect(bladeTransformsForChunk(3, -1, 1213, 500, heightAt).matrices).not.toEqual(a.matrices);
  expect(bladeTransformsForChunk(3, -2, 7, 500, heightAt).matrices).not.toEqual(a.matrices);
});

test('blades sit on the terrain inside their chunk, 0.5-0.9 m tall, upright', () => {
  const count = 400;
  const { matrices } = bladeTransformsForChunk(-4, 5, 1213, count, heightAt);
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const headings = new Set<number>();
  for (let n = 0; n < count; n++) {
    m.fromArray(matrices, n * 16).decompose(pos, quat, scale);
    expect(pos.x).toBeGreaterThanOrEqual(-4 * 16);
    expect(pos.x).toBeLessThan(-3 * 16);
    expect(pos.z).toBeGreaterThanOrEqual(5 * 16);
    expect(pos.z).toBeLessThan(6 * 16);
    expect(Math.abs(pos.y - heightAt(pos.x, pos.z))).toBeLessThan(0.1);
    expect(scale.y).toBeGreaterThanOrEqual(0.5);
    expect(scale.y).toBeLessThanOrEqual(0.9);
    // Rotation only about the vertical axis: local +Y stays world +Y.
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(quat).y).toBeCloseTo(1, 6);
    headings.add(Math.round(Math.atan2(matrices[n * 16 + 8], matrices[n * 16]) * 10));
  }
  expect(headings.size).toBeGreaterThan(20);
});

type Field = ReturnType<typeof createGrassField>;

function chunkMeshes(field: Field): THREE.InstancedMesh[] {
  return field.object.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
}

/** The chunk set the field should hold for a player at (x, z). */
function expectedKeys(x: number, z: number): string[] {
  const cs = GRASS.chunkSize;
  return chunksInRadius((Math.floor(x / cs) + 0.5) * cs, (Math.floor(z / cs) + 0.5) * cs, LOAD_RADIUS, cs);
}

/** Runs update() until the fill queue is empty; returns how many calls it took. */
function settle(field: Field, x: number, z: number): number {
  let calls = 0;
  do {
    field.update(calls, new THREE.Vector3(x, 0, z));
    calls++;
  } while (field.pendingCount() > 0 && calls < 1000);
  return calls;
}

test('grass field: one InstancedMesh per chunk with a shared geometry and material, pooled on the move', () => {
  const field = createGrassField({ heightAt, seed: 1213 });
  field.prefill(new THREE.Vector3(1, 0, 1));
  const first = chunkMeshes(field);
  expect(first.length).toBeGreaterThan(0);
  for (const mesh of first) {
    expect(mesh.count).toBe(BLADES);
    expect(mesh.geometry).toBe(first[0].geometry);
    expect(mesh.material).toBe(first[0].material);
    expect(mesh.castShadow).toBe(false);
  }
  // The player chunk (0,0) is covered: some mesh holds blades inside it.
  const covers00 = first.some((mesh) => {
    const x = mesh.instanceMatrix.array[12];
    const z = mesh.instanceMatrix.array[14];
    return x >= 0 && x < GRASS.chunkSize && z >= 0 && z < GRASS.chunkSize;
  });
  expect(covers00).toBe(true);

  // Moving inside the same chunk changes nothing.
  field.update(1, new THREE.Vector3(9, 0, 12));
  expect(chunkMeshes(field)).toEqual(first);
  expect(field.pendingCount()).toBe(0);

  // Moving far away and back reuses pooled meshes instead of allocating new ones.
  const seen = new Set<THREE.InstancedMesh>(first);
  settle(field, 500, 0);
  for (const mesh of chunkMeshes(field)) seen.add(mesh);
  const allocated = seen.size;
  settle(field, 1, 1);
  settle(field, 500, 0);
  settle(field, 1, 1);
  for (const mesh of chunkMeshes(field)) seen.add(mesh);
  expect(seen.size).toBe(allocated);
  expect(allocated).toBe(first.length);

  // Placement for a chunk is stable across reassignments, so chunks do not flicker.
  const back = chunkMeshes(field);
  const byOrigin = (list: THREE.InstancedMesh[]) =>
    new Map(list.map((mesh) => [`${mesh.instanceMatrix.array[12]},${mesh.instanceMatrix.array[14]}`,
      Array.from(mesh.instanceMatrix.array.slice(0, 64))]));
  expect(byOrigin(back)).toEqual(byOrigin(first));

  field.dispose();
  expect(field.object.children).toHaveLength(0);
});

test('prefill fills the whole chunk set at once', () => {
  const field = createGrassField({ heightAt, seed: 1213 });
  field.prefill(new THREE.Vector3(-20, 0, 37));
  expect(new Set(field.activeKeys())).toEqual(new Set(expectedKeys(-20, 37)));
  expect(chunkMeshes(field)).toHaveLength(expectedKeys(-20, 37).length);
  expect(field.pendingCount()).toBe(0);
  field.dispose();
});

test('a border crossing fills at most fillsPerFrame chunks per update, then converges', () => {
  const field = createGrassField({ heightAt, seed: 1213 });
  field.prefill(new THREE.Vector3(8, 0, 8));
  const before = new Set(field.activeKeys());
  // Step one chunk along +X.
  field.update(0, new THREE.Vector3(8 + GRASS.chunkSize, 0, 8));
  const added = field.activeKeys().filter((k) => !before.has(k));
  expect(added.length).toBeGreaterThan(0);
  expect(added.length).toBeLessThanOrEqual(GRASS.fillsPerFrame);
  expect(field.pendingCount()).toBeGreaterThan(0);
  // Only filled chunks are in the scene graph.
  expect(chunkMeshes(field)).toHaveLength(field.activeKeys().length);

  let prev = new Set(field.activeKeys());
  for (let n = 0; n < 50 && field.pendingCount() > 0; n++) {
    field.update(n, new THREE.Vector3(8 + GRASS.chunkSize, 0, 8));
    const now = field.activeKeys();
    expect(now.filter((k) => !prev.has(k)).length).toBeLessThanOrEqual(GRASS.fillsPerFrame);
    prev = new Set(now);
  }
  expect(new Set(field.activeKeys())).toEqual(new Set(expectedKeys(8 + GRASS.chunkSize, 8)));
  field.dispose();
});

test('a queued chunk that leaves range before it is filled is dropped, never filled', () => {
  const field = createGrassField({ heightAt, seed: 1213 });
  field.prefill(new THREE.Vector3(0, 0, 0));
  const farA = expectedKeys(500, 0);
  const farB = new Set(expectedKeys(1000, 0));
  field.update(0, new THREE.Vector3(500, 0, 0));
  const filledAtA = new Set(field.activeKeys());
  expect(field.pendingCount()).toBe(farA.length - GRASS.fillsPerFrame);
  // Jump again before the queue drains: the rest of the 500 m set must be dropped from the queue.
  field.update(1, new THREE.Vector3(1000, 0, 0));
  expect(field.pendingCount()).toBe(farB.size - GRASS.fillsPerFrame);
  for (let n = 2; n < 100 && field.pendingCount() > 0; n++) {
    field.update(n, new THREE.Vector3(1000, 0, 0));
    for (const key of field.activeKeys()) expect(farB.has(key)).toBe(true);
  }
  expect(new Set(field.activeKeys())).toEqual(farB);
  for (const key of farA) if (!filledAtA.has(key)) expect(farB.has(key)).toBe(false);
  field.dispose();
});
