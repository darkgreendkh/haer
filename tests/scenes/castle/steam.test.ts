import * as THREE from 'three';
import { expect, test } from 'vitest';
import { STEAM_TINT_GAIN, createSteam, puffState } from '../../../src/scenes/grassland/castle/steam';

test('puffs grow, rise and fade out', () => {
  let prev = puffState(0, 6);
  for (let a = 0.1; a <= 6; a += 0.1) {
    const s = puffState(a, 6);
    expect(s.scale).toBeGreaterThanOrEqual(prev.scale); expect(s.rise).toBeGreaterThanOrEqual(prev.rise);
    prev = s;
  }
  expect(puffState(0, 6).opacity).toBe(0); expect(puffState(6, 6).opacity).toBe(0);
  expect(puffState(2, 6).opacity).toBeGreaterThan(0.5);
});
test('puffState scale runs from 1 to 3', () => {
  expect(puffState(0, 6).scale).toBeCloseTo(1, 5); expect(puffState(6, 6).scale).toBeCloseTo(3, 5);
});
test('steam reuses a fixed pool', () => {
  const s = createSteam(60, 1), e = [new THREE.Vector3(0, 20, 0), new THREE.Vector3(3, 20, 0)];
  for (let i = 0; i < 1000; i++) s.update(0.05, e, new THREE.Vector3(0.5, 0, 0));
  expect((s.object as THREE.InstancedMesh).count).toBeLessThanOrEqual(60);
  s.dispose();
});
test('puffs stay in the world and drift with the wind when emitters move away', () => {
  const s = createSteam(60, 2), m = s.object as THREE.InstancedMesh;
  const wind = new THREE.Vector3(0.6, 0, 0.2), p = new THREE.Vector3(), q = new THREE.Vector3();
  s.update(1, [new THREE.Vector3(0, 20, 0)], wind);
  expect(m.count).toBeGreaterThan(0);
  const mat = new THREE.Matrix4(); m.getMatrixAt(0, mat); p.setFromMatrixPosition(mat);
  s.update(1, [], wind); // emitter gone (castle walked off)
  m.getMatrixAt(0, mat); q.setFromMatrixPosition(mat);
  expect(q.x - p.x).toBeCloseTo(0.6, 1); expect(q.y).toBeGreaterThan(p.y);
  s.dispose();
});
test('effective steam colour stays under the bloom threshold', () => {
  const c = new THREE.Color(0xf3eee4).multiplyScalar(STEAM_TINT_GAIN);
  expect(0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b).toBeLessThanOrEqual(0.8);
});
test('a long dt spreads new puffs along their drift instead of stacking them', () => {
  const s = createSteam(60, 3), m = s.object as THREE.InstancedMesh, mat = new THREE.Matrix4();
  s.update(2, [new THREE.Vector3(0, 20, 0)], new THREE.Vector3(1, 0, 0));
  const xs: number[] = [];
  for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, mat); xs.push(mat.elements[12]); }
  expect(m.count).toBeGreaterThanOrEqual(3);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.5);
  s.dispose();
});
