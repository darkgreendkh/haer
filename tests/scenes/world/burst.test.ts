import * as THREE from 'three';
import { expect, test } from 'vitest';
import { ParticleBurst } from '../../../src/scenes/world/burst';

const DT = 1 / 60;
const opts = { capacity: 50, color: 0xcfe2f0, size: 0.04, gravity: -9.8, life: 1.2, seed: 7 };

/** Alpha of every slot, and the positions of the live ones. */
function live(b: ParticleBurst): { alphas: number[]; ys: number[] } {
  const geo = b.points.geometry;
  const pos = geo.getAttribute('position');
  const alpha = geo.getAttribute('aAlpha');
  const alphas: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < alpha.count; i++) {
    alphas.push(alpha.getX(i));
    if (alpha.getX(i) > 0) ys.push(pos.getY(i));
  }
  return { alphas, ys };
}

function step(b: ParticleBurst, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) b.update(DT);
}

test('a burst never holds more particles than its capacity', () => {
  const b = new ParticleBurst(opts);
  expect(b.alive).toBe(0);
  expect(b.points.geometry.getAttribute('position').count).toBe(50);
  for (let k = 0; k < 3; k++) b.emit(new THREE.Vector3(0, 2, 0), 40, 2, 0.3);
  expect(b.alive).toBe(50);
  expect(live(b).alphas.filter((a) => a > 0)).toHaveLength(50);

  // The oldest are reused: 40 now, 40 more 0.5 s later (overwriting 30 of the first), then past the first batch's life.
  const c = new ParticleBurst(opts);
  c.emit(new THREE.Vector3(), 40, 2, 0.3);
  step(c, 0.5);
  c.emit(new THREE.Vector3(), 40, 2, 0.3);
  expect(c.alive).toBe(50);
  step(c, 0.8);
  expect(c.alive).toBe(40);
  b.dispose();
  c.dispose();
});

test('particles fall under gravity and are all gone after their life', () => {
  const b = new ParticleBurst(opts);
  b.emit(new THREE.Vector3(1, 5, -2), 30, 1.5, 0.2);
  const mean = (v: number[]) => v.reduce((a, x) => a + x, 0) / v.length;
  const start = live(b);
  expect(start.ys).toHaveLength(30);
  expect(Math.abs(mean(start.ys) - 5)).toBeLessThan(0.3);
  const fresh = Math.min(...start.alphas.filter((a) => a > 0));

  step(b, 0.3);
  const early = live(b);
  step(b, 0.4);
  const later = live(b);
  expect(later.ys).toHaveLength(30);
  // Under gravity the swarm accelerates downward: it has dropped by about g t^2 / 2 (speed only spreads it).
  expect(mean(early.ys)).toBeLessThan(5);
  expect(mean(later.ys)).toBeLessThan(mean(early.ys) - 1);
  expect(mean(later.ys)).toBeLessThan(5 - 0.5 * 9.8 * 0.7 * 0.7 + 1.5 * 0.7 * 0.5);
  // ... and fades.
  expect(Math.max(...later.alphas)).toBeLessThan(fresh);

  step(b, 0.55);
  expect(b.alive).toBe(0);
  expect(live(b).alphas.every((a) => a === 0)).toBe(true);
  b.dispose();
});

test('a burst is one Points draw call whose shader ends with tonemapping and colour space', () => {
  const b = new ParticleBurst(opts);
  expect(b.points).toBeInstanceOf(THREE.Points);
  expect(b.points.frustumCulled).toBe(false);
  const mat = b.points.material as THREE.ShaderMaterial;
  expect(mat.fragmentShader).toContain('#include <tonemapping_fragment>');
  expect(mat.fragmentShader).toContain('#include <colorspace_fragment>');
  // Per-particle colour: the default colour unless emit names another.
  b.emit(new THREE.Vector3(), 2, 1, 0.1);
  b.emit(new THREE.Vector3(), 1, 1, 0.1, 0xe3a0b4);
  const col = b.points.geometry.getAttribute('color');
  const water = new THREE.Color(0xcfe2f0);
  const petal = new THREE.Color(0xe3a0b4);
  expect(col.getX(0)).toBeCloseTo(water.r, 5);
  expect(col.getZ(1)).toBeCloseTo(water.b, 5);
  expect(col.getX(2)).toBeCloseTo(petal.r, 5);
  expect(col.getY(2)).toBeCloseTo(petal.g, 5);
  const geo = b.points.geometry;
  const disposed = watchDispose(geo);
  b.dispose();
  expect(disposed()).toBe(true);
});

function watchDispose(geo: THREE.BufferGeometry): () => boolean {
  let done = false;
  geo.addEventListener('dispose', () => {
    done = true;
  });
  return () => done;
}
