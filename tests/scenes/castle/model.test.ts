import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CASTLE } from '../../../src/config';
import { createBlueprint } from '../../../src/scenes/grassland/castle/blueprint';
import {
  barrelGeometry, createCastleModel, partGeometry, prismGeometry, stringerGeometry,
} from '../../../src/scenes/grassland/castle/model';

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

/**
 * For a closed convex piece around `centre`: every triangle's winding normal points away from the centre (so front
 * faces are outside and the outline shell grows outward), and the stored vertex normals agree with the winding.
 */
function expectOutwardFaces(geo: THREE.BufferGeometry, centre: THREE.Vector3, label: string): void {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position'), nrm = g.getAttribute('normal');
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), v = new THREE.Vector3();
  let faces = 0;
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    n.subVectors(b, a).cross(v.subVectors(c, a));
    if (n.lengthSq() < 1e-14) continue;
    faces++;
    const centroid = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    expect(n.dot(centroid.sub(centre)), `${label} face ${i / 3} winds inward`).toBeGreaterThan(0);
    for (let k = 0; k < 3; k++) expect(v.fromBufferAttribute(nrm, i + k).dot(n), `${label} face ${i / 3} normal`).toBeGreaterThan(0);
  }
  expect(faces).toBeGreaterThan(0);
}

function vertexMean(geo: THREE.BufferGeometry): THREE.Vector3 {
  const pos = geo.getAttribute('position'), m = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) m.add(v.fromBufferAttribute(pos, i));
  return m.multiplyScalar(1 / pos.count);
}

test('custom primitives wind outward: gable prism, hull barrel, stair stringer', () => {
  const prism = prismGeometry();
  expectOutwardFaces(prism, new THREE.Vector3(0, -1 / 6, 0), 'prism');
  for (const size of [[14, 5, 18], [1.9, 1.5, 1.9]] as Array<[number, number, number]>) {
    expectOutwardFaces(barrelGeometry(size, new THREE.Color(0x8a5a3a)), new THREE.Vector3(), `barrel ${size}`);
  }
  for (const [steps, rise] of [[8, 0.3], [1, 0.2], [12, 0.31]]) {
    const s = stringerGeometry(steps, rise, 1.13);
    expectOutwardFaces(s, vertexMean(s), `stringer ${steps}x${rise}`);
  }
});
test('every blueprint part is built with outward faces around its own centre', () => {
  for (const p of createBlueprint(7).parts) {
    expectOutwardFaces(partGeometry(p), new THREE.Vector3(...p.position), `${p.kind}/${p.shape}`);
  }
});
test('leg bones share one outline shell per bone kind across the four legs', () => {
  const m = createCastleModel(createBlueprint(7));
  for (const part of ['thigh', 'shin', 'foot'] as const) {
    const shells = new Set(m.legs.map((l) => (l[part].children.find((c) => c.name === 'outline') as THREE.Mesh).geometry));
    expect(shells.size).toBe(1);
  }
  const parent = new THREE.Group(); parent.add(m.root, m.legs[0].thigh);
  m.dispose();
  expect(parent.children).toHaveLength(0);
});

test('the door leaf is separate, hinged at its edge, and the castle stays within budget', () => {
  const m = createCastleModel(createBlueprint(7));
  expect(m.doorLeaf).toBeDefined();
  expect(m.doorLeaf.parent).toBe(m.root);

  m.root.updateMatrixWorld(true);
  const box0 = new THREE.Box3().setFromObject(m.doorLeaf);
  const c0 = box0.getCenter(new THREE.Vector3());

  m.doorLeaf.rotation.y = Math.PI / 2;
  m.root.updateMatrixWorld(true);
  const box1 = new THREE.Box3().setFromObject(m.doorLeaf);
  const c1 = box1.getCenter(new THREE.Vector3());

  // Hinged at local -X edge: rotating 90 deg moves center to the hinge X side and away from the door plane
  expect(c1.x).toBeLessThan(c0.x - 0.3);
  expect(Math.abs(c1.z - c0.z)).toBeGreaterThan(0.3);
  expect(m.drawCalls()).toBeLessThanOrEqual(CASTLE.maxDrawCalls);
  m.dispose();
});
