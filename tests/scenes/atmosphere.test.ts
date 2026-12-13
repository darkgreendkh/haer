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
