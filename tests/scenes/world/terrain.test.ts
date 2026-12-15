import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { PhysicsWorld, initPhysics } from '../../../src/physics/PhysicsWorld';
import { addHeightfield, buildHeightMesh } from '../../../src/scenes/world/terrain';

beforeAll(async () => {
  await initPhysics();
});

test('the height mesh and the heightfield both follow heightAt at the grid nodes', () => {
  const size = 40;
  const samples = 11;
  const heightAt = (x: number, z: number) => 0.25 * x + 1.5 * Math.sin(z * 0.2);
  const slopes: number[] = [];
  const mesh = buildHeightMesh({
    heightAt,
    size,
    samples,
    name: 'test-terrain',
    colorAt: (_x, _z, _y, slope) => {
      slopes.push(slope);
      return 0x808080;
    },
  });

  expect(mesh.name).toBe('test-terrain');
  expect(mesh.receiveShadow).toBe(true);
  const pos = mesh.geometry.getAttribute('position');
  expect(pos.count).toBe(samples * samples);
  for (let i = 0; i < pos.count; i++) {
    expect(pos.getY(i)).toBeCloseTo(heightAt(pos.getX(i), pos.getZ(i)), 5);
  }
  const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
  expect(box.min.x).toBeCloseTo(-size / 2, 6);
  expect(box.max.z).toBeCloseTo(size / 2, 6);
  expect(mesh.geometry.getAttribute('color').count).toBe(samples * samples);
  expect(slopes).toHaveLength(samples * samples);
  expect(Math.min(...slopes)).toBeGreaterThan(0);

  const physics = new PhysicsWorld();
  addHeightfield(physics, heightAt, size, samples);
  const cell = size / (samples - 1);
  for (let i = 0; i < samples; i++) {
    for (let j = 0; j < samples; j++) {
      const x = -size / 2 + i * cell;
      const z = -size / 2 + j * cell;
      // A ray exactly through a vertex can slip between triangles; nudge it 1 mm toward the centre.
      const hit = physics.castRayDown(x - Math.sign(x) * 0.001, z - Math.sign(z) * 0.001, 100);
      expect(hit).not.toBeNull();
      expect(Math.abs(hit! - heightAt(x, z))).toBeLessThan(0.01);
    }
  }
  physics.dispose();
  mesh.geometry.dispose();
});
