import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LIGHTING } from '../../src/config';
import { createSunLight } from '../../src/scenes/grassland/GrasslandScene';
import { SUN_DIRECTION } from '../../src/scenes/grassland/sky';
import { followShadow, snapToTexel } from '../../src/render/shadowFollow';

test('snapToTexel is stable for sub-texel moves and steps by whole texels', () => {
  const dir = new THREE.Vector3(0.76, 0.6, 0.2).normalize(), out = new THREE.Vector3(), texel = 140 / 2048;
  const a = snapToTexel(new THREE.Vector3(10, 0, 10), dir, texel, new THREE.Vector3()).clone();
  const b = snapToTexel(new THREE.Vector3(10 + texel * 0.3, 0, 10), dir, texel, out).clone();
  expect(a.distanceTo(b)).toBeLessThan(texel * 0.9 + 1e-9);
  expect(snapToTexel(new THREE.Vector3(10, 0, 10), dir, texel, out).distanceTo(new THREE.Vector3(10, 0, 10))).toBeLessThanOrEqual(texel);
});

test('snapped light-space coordinates are whole texels', () => {
  const dir = new THREE.Vector3(0.76, 0.6, 0.2).normalize(), texel = 140 / 2048;
  const p = snapToTexel(new THREE.Vector3(37.31, 2, -81.77), dir, texel, new THREE.Vector3());
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
  const up = new THREE.Vector3().crossVectors(dir, right);
  expect(p.dot(right) / texel).toBeCloseTo(Math.round(p.dot(right) / texel), 6);
  expect(p.dot(up) / texel).toBeCloseTo(Math.round(p.dot(up) / texel), 6);
});

test('followShadow moves the shadow target to a far-away focus and keeps the sun offset', () => {
  const sun = createSunLight();
  const focus = new THREE.Vector3(200, 0, 150);
  followShadow(sun, focus);
  expect(sun.target.position.distanceTo(focus)).toBeLessThan(0.2);
  const off = sun.position.clone().sub(sun.target.position);
  expect(off.length()).toBeCloseTo(LIGHTING.sunDistance, 6);
  expect(off.clone().normalize().distanceTo(SUN_DIRECTION)).toBeLessThan(1e-9);
});
