import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LIGHTING } from '../../src/config';
import { createPaintedMaterial } from '../../src/render/painted';
import { createClouds } from '../../src/scenes/grassland/clouds';
import { createSunLight } from '../../src/scenes/grassland/GrasslandScene';
import { SUN_DIRECTION } from '../../src/scenes/grassland/sky';

function puffPositions(group: THREE.Group): number[][] {
  return group.children.map((cloud) => [
    ...cloud.position.toArray(),
    ...cloud.children.flatMap((puff) => puff.position.toArray()),
  ]);
}

test('SUN_DIRECTION is normalised, parallel to LIGHTING.sunDirection and matches the directional light', () => {
  expect(SUN_DIRECTION.length()).toBeCloseTo(1, 10);
  const configured = new THREE.Vector3(...LIGHTING.sunDirection).normalize();
  expect(SUN_DIRECTION.dot(configured)).toBeCloseTo(1, 10);
  const sun = createSunLight();
  const lightDir = sun.position.clone().sub(sun.target.position).normalize();
  expect(lightDir.dot(SUN_DIRECTION)).toBeCloseTo(1, 10);
});

test('createClouds is deterministic per seed and differs across seeds', () => {
  const a = createClouds(42).group;
  expect(puffPositions(createClouds(42).group)).toEqual(puffPositions(a));
  expect(puffPositions(createClouds(43).group)).not.toEqual(puffPositions(a));
});

test('clouds: default 24, 5-9 puffs each, 120-200 m up, within 900 m, no shadows', () => {
  const { group } = createClouds(1213);
  expect(group.children).toHaveLength(24);
  for (const cloud of group.children) {
    expect(cloud.children.length).toBeGreaterThanOrEqual(5);
    expect(cloud.children.length).toBeLessThanOrEqual(9);
    expect(cloud.position.y).toBeGreaterThanOrEqual(120);
    expect(cloud.position.y).toBeLessThanOrEqual(200);
    expect(Math.hypot(cloud.position.x, cloud.position.z)).toBeLessThanOrEqual(900);
    for (const puff of cloud.children) {
      expect(puff.castShadow).toBe(false);
      expect(puff.receiveShadow).toBe(false);
    }
  }
});

test('clouds drift along +X at 2 m/s and wrap past 900 m, shrinking to nothing at the wrap', () => {
  const clouds = createClouds(5, 1);
  const cloud = clouds.group.children[0];
  const { y, z } = cloud.position;

  cloud.position.x = 0;
  clouds.update(10);
  expect(cloud.position.x).toBeCloseTo(20, 10);
  expect(cloud.position.y).toBe(y);
  expect(cloud.position.z).toBe(z);
  expect(cloud.scale.x).toBe(1);

  cloud.position.x = 899;
  clouds.update(1);
  expect(cloud.position.x).toBeCloseTo(-899, 10);
  expect(cloud.scale.x).toBeLessThan(0.001);
});

/** Order-sensitive digest of every cloud and puff transform (positions, scales, turns). */
function cloudDigest(group: THREE.Group) {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let ss = 0;
  let n = 0;
  const counts: number[] = [];
  for (const c of group.children) {
    counts.push(c.children.length);
    sx += c.position.x;
    sy += c.position.y;
    sz += c.position.z;
    ss += c.scale.x + c.rotation.y;
    for (const p of c.children) {
      n++;
      sx += p.position.x * 0.001;
      sy += p.position.y * 0.001;
      sz += p.position.z * 0.001;
      ss += p.scale.x + p.scale.y * 2 + p.scale.z * 3;
    }
  }
  return { counts, n, sx, sy, sz, ss };
}

test('createClouds without options is exactly the original grassland clouds', () => {
  // Digests recorded from the implementation before the options existed (commit 594c1bb).
  const recorded = [
    { seed: 1213, count: undefined, n: 173, sx: 1542.616647, sy: 3938.511407, sz: 1821.210314, ss: 10748.487644,
      counts: [6, 9, 6, 6, 7, 7, 9, 8, 5, 6, 9, 5, 9, 5, 8, 8, 9, 9, 8, 8, 9, 6, 5, 6] },
    { seed: 77, count: 12, n: 80, sx: -715.301126, sy: 1903.382652, sz: -1346.939948, ss: 4994.604207,
      counts: [5, 6, 7, 9, 7, 5, 8, 5, 6, 7, 8, 7] },
  ];
  for (const r of recorded) {
    for (const group of [createClouds(r.seed, r.count).group, createClouds(r.seed, r.count, {}).group]) {
      const d = cloudDigest(group);
      expect(d.counts).toEqual(r.counts);
      expect(d.n).toBe(r.n);
      expect(d.sx).toBeCloseTo(r.sx, 5);
      expect(d.sy).toBeCloseTo(r.sy, 5);
      expect(d.sz).toBeCloseTo(r.sz, 5);
      expect(d.ss).toBeCloseTo(r.ss, 5);
      // One mesh per puff, sharing one unit sphere and one unfogged painted material in the original colour.
      const puff = group.children[0].children[0] as THREE.Mesh;
      const geo = puff.geometry as THREE.SphereGeometry;
      expect(geo.parameters).toMatchObject({ radius: 1, widthSegments: 16, heightSegments: 10 });
      const mat = puff.material as THREE.MeshToonMaterial;
      expect(mat.color.getHex()).toBe(0xccc8c2);
      expect(mat.fog).toBe(false);
      for (const cloud of group.children) {
        for (const p of cloud.children) {
          expect((p as THREE.Mesh).isMesh && !(p as THREE.InstancedMesh).isInstancedMesh).toBe(true);
          expect((p as THREE.Mesh).geometry).toBe(geo);
          expect((p as THREE.Mesh).material).toBe(mat);
        }
      }
    }
  }
});

test('createClouds honours colour and height range', () => {
  const custom = createClouds(77, 14, { color: 0xbac3cf, minHeight: -48, maxHeight: -30, fieldRadius: 420 });
  expect(custom.group.children).toHaveLength(14);
  for (const cloud of custom.group.children) {
    expect(cloud.position.y).toBeGreaterThanOrEqual(-48);
    expect(cloud.position.y).toBeLessThanOrEqual(-30);
    expect(Math.hypot(cloud.position.x, cloud.position.z)).toBeLessThanOrEqual(420);
    const puff = cloud.children[0] as THREE.Mesh;
    expect((puff.material as THREE.MeshToonMaterial).color.getHex()).toBe(0xbac3cf);
  }

  const c0 = custom.group.children[0];
  c0.position.x = 419;
  custom.update(1);
  expect(c0.position.x).toBeCloseTo(-419, 10);
  expect(c0.scale.x).toBeLessThan(0.02);
});

test('merged clouds draw every puff in one instanced mesh that matches and drifts with the separate puffs', () => {
  const opts = { color: 0xbac3cf, minHeight: -48, maxHeight: -30, fieldRadius: 420 };
  const separate = createClouds(31, 16, opts);
  const merged = createClouds(31, 16, { ...opts, merged: true });

  const meshes: THREE.Mesh[] = [];
  merged.group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  expect(meshes).toHaveLength(1);
  const inst = meshes[0] as THREE.InstancedMesh;
  expect(inst.isInstancedMesh).toBe(true);
  expect(inst.frustumCulled).toBe(false);
  expect(inst.castShadow).toBe(false);
  expect((inst.material as THREE.MeshToonMaterial).color.getHex()).toBe(0xbac3cf);
  expect((inst.material as THREE.MeshToonMaterial).fog).toBe(false);

  const puffs: THREE.Object3D[] = [];
  for (const cloud of separate.group.children) puffs.push(...cloud.children);
  expect(inst.count).toBe(puffs.length);

  const a = new THREE.Matrix4();
  const expectSame = (): void => {
    separate.group.updateMatrixWorld(true);
    merged.group.updateMatrixWorld(true);
    for (let i = 0; i < puffs.length; i++) {
      inst.getMatrixAt(i, a);
      const b = puffs[i].matrixWorld;
      for (let k = 0; k < 16; k++) expect(a.elements[k], `puff ${i} element ${k}`).toBeCloseTo(b.elements[k], 4);
    }
  };
  expectSame();
  // Drift, wrap and the edge fade at the wrap stay in step.
  for (let t = 0; t < 400; t++) {
    separate.update(0.5);
    merged.update(0.5);
  }
  expectSame();
});

test('painted materials keep the fog chunk after the style patch', () => {
  const mat = createPaintedMaterial({});
  expect(mat.fog).toBe(true);
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.toon.vertexShader,
    fragmentShader: THREE.ShaderLib.toon.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  expect(shader.fragmentShader).toContain('uPaperStrength');
  expect(shader.fragmentShader).toContain('#include <fog_fragment>');
  expect(shader.vertexShader).toContain('#include <fog_vertex>');
});
