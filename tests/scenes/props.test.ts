import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { WORLD } from '../../src/config';
import { createProps, scatterPoints } from '../../src/scenes/grassland/props';
import { CASTLE } from '../../src/config';
import { castleRoute } from '../../src/scenes/grassland/castle/route';
import { createHeightFn } from '../../src/scenes/grassland/terrain';

describe('scatterPoints', () => {
  test('respects minDist, radius and exclusion', () => {
    const pts = scatterPoints(5, 30, 300, 12, (x, z) => Math.hypot(x, z) < 15);
    expect(pts.length).toBe(30);
    for (const p of pts) {
      expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(300);
      expect(Math.hypot(p.x, p.z)).toBeGreaterThanOrEqual(15);
    }
    for (let a = 0; a < pts.length; a++) {
      for (let b = a + 1; b < pts.length; b++) {
        expect(Math.hypot(pts[a].x - pts[b].x, pts[a].z - pts[b].z)).toBeGreaterThanOrEqual(12);
      }
    }
  });

  test('is deterministic and terminates when impossible', () => {
    expect(scatterPoints(5, 10, 300, 12, () => false)).toEqual(scatterPoints(5, 10, 300, 12, () => false));
    expect(scatterPoints(5, 1000, 10, 50, () => false).length).toBeLessThan(1000);
  });
});

describe('createProps', () => {
  const heightAt = createHeightFn(WORLD.seed);

  test('is deterministic for the same seed and differs for another', () => {
    const a = createProps(heightAt, 7);
    const b = createProps(heightAt, 7);
    const c = createProps(heightAt, 8);
    const plain = (cs: typeof a.colliders) => cs.map((k) => ({ ...k, center: k.center.toArray(), halfExtents: k.kind === 'box' ? k.halfExtents.toArray() : undefined }));
    expect(plain(a.colliders)).toEqual(plain(b.colliders));
    expect(plain(a.colliders)).not.toEqual(plain(c.colliders));
  });

  test('places 30 trees (cylinders) and 60 rocks (boxes)', () => {
    const { colliders } = createProps(heightAt, WORLD.seed);
    expect(colliders.filter((c) => c.kind === 'cylinder').length).toBe(30);
    expect(colliders.filter((c) => c.kind === 'box').length).toBe(60);
  });

  test('no collider in the spawn, castle or edge exclusion zones', () => {
    for (const seed of [WORLD.seed, 1, 2, 3]) {
      for (const c of createProps(heightAt, seed).colliders) {
        expect(Math.hypot(c.center.x, c.center.z)).toBeGreaterThanOrEqual(15);
        expect(castleRoute.distanceTo(c.center.x, c.center.z)).toBeGreaterThanOrEqual(CASTLE.route.bandHalfWidth + 12);
        expect(Math.hypot(c.center.x, c.center.z)).toBeLessThanOrEqual(WORLD.playableRadius - 10);
      }
    }
  });

  test('flowers are two instanced meshes with 40 patches of 80-150', () => {
    const { group } = createProps(heightAt, WORLD.seed);
    const inst: { count: number }[] = [];
    group.traverse((o) => { if ((o as { isInstancedMesh?: boolean }).isInstancedMesh) inst.push(o as unknown as { count: number }); });
    expect(inst.length).toBe(2);
    expect(inst[0].count).toBe(inst[1].count);
    expect(inst[0].count).toBeGreaterThanOrEqual(40 * 80);
    expect(inst[0].count).toBeLessThanOrEqual(40 * 150);
  });

  test('flower heads clear the grass: min top >= 0.6 m, median >= 0.85 m above terrain', () => {
    const { group } = createProps(heightAt, WORLD.seed);
    const inst: THREE.InstancedMesh[] = [];
    group.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) inst.push(o as THREE.InstancedMesh); });
    const heads = inst.find((m) => m.geometry.getAttribute('aHeadK'))!;
    const k = heads.geometry.getAttribute('aHeadK');
    heads.geometry.computeBoundingBox();
    const topUnit = heads.geometry.boundingBox!.max.y; // unit-frame head top (stem top is y = 1)
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const tops: number[] = [];
    for (let i = 0; i < heads.count; i++) {
      heads.getMatrixAt(i, m);
      pos.setFromMatrixPosition(m);
      const h = new THREE.Vector3().setFromMatrixColumn(m, 1).length();
      const top = pos.y + h + (topUnit - 1) * k.getX(i) * h;
      tops.push(top - heightAt(pos.x, pos.z));
    }
    tops.sort((a, b) => a - b);
    expect(tops[0]).toBeGreaterThanOrEqual(0.6);
    expect(tops[Math.floor(tops.length / 2)]).toBeGreaterThanOrEqual(0.85);
  });
});
