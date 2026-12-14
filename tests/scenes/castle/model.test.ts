import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CASTLE } from '../../../src/config';
import { createBlueprint } from '../../../src/scenes/grassland/castle/blueprint';
import { createCastleModel } from '../../../src/scenes/grassland/castle/model';

test('model stays within the draw call budget', () => {
  const m = createCastleModel(createBlueprint(7));
  expect(m.drawCalls()).toBeLessThanOrEqual(CASTLE.maxDrawCalls);
  m.dispose();
});
test('stairs unfold from vertical to flat', () => {
  const m = createCastleModel(createBlueprint(7));
  m.setStairs(8, 0.3, 0); const box0 = new THREE.Box3().setFromObject(m.stairs);
  m.setStairs(8, 0.3, 1); const box1 = new THREE.Box3().setFromObject(m.stairs);
  expect(box0.max.y - box0.min.y).toBeGreaterThan(box1.max.y - box1.min.y);
  expect(box1.min.y).toBeCloseTo(-8 * 0.3, 1);              // 放平时最下一级落在门廊下方 8 级处
  m.dispose();
});

test('setLeg spans the thigh hip->knee and the shin knee->foot, with the pad at the foot', () => {
  const m = createCastleModel(createBlueprint(7));
  const hip = new THREE.Vector3(10, 7, 3), knee = new THREE.Vector3(14, 5, 3.5), foot = new THREE.Vector3(12.5, 0.2, 4);
  m.setLeg(1, hip, knee, foot);
  const { thigh, shin, foot: pad } = m.legs[1];
  for (const o of [thigh, shin, pad]) o.updateMatrixWorld();
  expect(thigh.position.distanceTo(hip)).toBeLessThan(1e-6);
  expect(new THREE.Vector3(0, -CASTLE.thighLength, 0).applyMatrix4(thigh.matrixWorld).distanceTo(knee)).toBeLessThan(1e-4);
  expect(shin.position.distanceTo(knee)).toBeLessThan(1e-6);
  expect(new THREE.Vector3(0, -CASTLE.shinLength, 0).applyMatrix4(shin.matrixWorld).distanceTo(foot)).toBeLessThan(1e-4);
  expect(pad.position.distanceTo(foot)).toBeLessThan(1e-6);
  for (const o of [thigh, shin, pad]) expect(o.parent).toBeNull();     // world-space, not under root
  m.dispose();
});
test('unfold only rotates the flight; geometry is rebuilt only when steps or rise change', () => {
  const m = createCastleModel(createBlueprint(7));
  m.setStairs(6, 0.3, 0);
  const mesh = m.stairs.children[0] as THREE.Mesh, geo = mesh.geometry;
  m.setStairs(6, 0.3, 0.5); m.setStairs(6, 0.3, 1);
  expect(mesh.geometry).toBe(geo);
  expect(m.stairs.rotation.x).toBeCloseTo(0, 6);
  m.setStairs(7, 0.3, 1);
  expect(mesh.geometry).not.toBe(geo);
  expect(mesh.children.filter((c) => (c as THREE.Mesh).isMesh)).toHaveLength(1);   // one outline, old one removed
  const before = m.drawCalls(); m.setStairs(9, 0.25, 1);
  expect(m.drawCalls()).toBe(before);
  m.dispose();
});
test('windows glow above the bloom threshold without blowing out', () => {
  const m = createCastleModel(createBlueprint(7));
  const win = m.root.getObjectByName('castle-windows') as THREE.Mesh;
  const c = (win.material as THREE.MeshBasicMaterial).color;
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  expect(lum).toBeGreaterThan(0.85); expect(lum).toBeLessThan(1.5);
  expect(c.r).toBeGreaterThan(c.g); expect(c.g).toBeGreaterThan(c.b);     // warm, not white
  m.dispose();
});
