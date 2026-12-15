import * as THREE from 'three';
import { expect, test } from 'vitest';
import { RAINGARDEN } from '../../../src/config';
import { createRaingardenLayout } from '../../../src/scenes/raingarden/layout';
import { createRain } from '../../../src/scenes/raingarden/rain';

const layout = createRaingardenLayout(RAINGARDEN.seed);

test('rain is clipped by stepped boxes following the greenhouse gable', () => {
  const { interior, shelters, eaveHeight } = layout.greenhouse;
  expect(shelters.length).toBeGreaterThan(2);
  const rain = createRain(shelters);
  // The shader gets exactly the boxes passed, min/max in order.
  expect(rain.shelterUniform.length).toBe(shelters.length * 2);
  shelters.forEach((b, i) => {
    expect(rain.shelterUniform[i * 2].equals(b.min)).toBe(true);
    expect(rain.shelterUniform[i * 2 + 1].equals(b.max)).toBe(true);
  });
  const mat = rain.mesh.material as THREE.ShaderMaterial;
  expect(mat.uniforms.uShelters.value).toBe(rain.shelterUniform);
  expect(mat.fragmentShader).toContain('discard');
  expect(mat.fragmentShader).toContain(`#define SHELTERS ${shelters.length}`);

  // Every box lies inside the glass: within the interior box and under the gable roof.
  const zMid = (interior.min.z + interior.max.z) / 2;
  const half = (interior.max.z - interior.min.z) / 2;
  const roofY = (z: number): number =>
    eaveHeight + (interior.max.y - eaveHeight) * (1 - Math.abs(z - zMid) / half);
  // Allow half a step's overshoot: the clip follows the slope in steps.
  const step = (interior.max.y - eaveHeight) / (shelters.length - 1);
  for (const b of shelters) {
    expect(interior.containsBox(b)).toBe(true);
    for (const z of [b.min.z, b.max.z]) expect(b.max.y).toBeLessThanOrEqual(roofY(z) + step / 2 + 1e-6);
  }
  const clipped = (p: THREE.Vector3): boolean => shelters.some((b) => b.containsPoint(p));

  // The interior is clipped, near the floor and up under the ridge.
  const centre = interior.getCenter(new THREE.Vector3());
  expect(clipped(centre)).toBe(true);
  expect(clipped(new THREE.Vector3(0, 1, zMid))).toBe(true);
  expect(clipped(new THREE.Vector3(0, interior.max.y - 0.15, zMid))).toBe(true);
  // Just above the roof slope (outside the glass) the rain still falls, though it is inside the interior box.
  for (const z of [interior.min.z + 0.5, interior.min.z + 2, interior.max.z - 1]) {
    const above = new THREE.Vector3(1, roofY(z) + 0.35, z);
    expect(interior.containsPoint(above)).toBe(true);
    expect(clipped(above)).toBe(false);
    expect(layout.isSheltered(above)).toBe(true); // isSheltered keeps meaning "inside the interior box"
  }
  rain.dispose();
});

test('isSheltered means inside the greenhouse interior box', () => {
  const { interior, door } = layout.greenhouse;
  const centre = interior.getCenter(new THREE.Vector3());
  expect(layout.isSheltered(centre)).toBe(true);
  const [dx, dy, dz] = door.position;
  const outside = new THREE.Vector3(dx - Math.sin(door.rotY), dy + 1.2, dz - Math.cos(door.rotY));
  expect(layout.isSheltered(outside)).toBe(false);
  const [sx, sy, sz] = layout.shed.center;
  expect(layout.isSheltered({ x: sx, y: sy, z: sz })).toBe(false);
  expect(layout.isSheltered({ x: layout.pond.center[0] + 8, y: 1, z: layout.pond.center[1] })).toBe(false);
  expect(layout.isSheltered({ x: 0, y: 1, z: 0 })).toBe(false);
});

test('rain is one draw call that never gets culled', () => {
  const rain = createRain(layout.greenhouse.shelters);
  let meshes = 0;
  rain.mesh.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes++;
  });
  expect(meshes).toBe(1);
  expect(rain.mesh.frustumCulled).toBe(false);
  expect(rain.mesh.castShadow).toBe(false);
  const mat = rain.mesh.material as THREE.ShaderMaterial;
  expect(mat.transparent).toBe(true);
  expect(mat.depthWrite).toBe(false);
  expect(mat.fragmentShader).toContain('#include <tonemapping_fragment>');
  expect(mat.fragmentShader).toContain('#include <colorspace_fragment>');
  // RAINGARDEN.rainDrops quads (4 vertices, 2 triangles each).
  const geo = rain.mesh.geometry;
  expect(geo.getAttribute('position').count).toBe(RAINGARDEN.rainDrops * 4);
  expect(geo.index!.count).toBe(RAINGARDEN.rainDrops * 6);
  // Gentle: a pale, mostly transparent streak never reaches the bloom threshold.
  const c = mat.uniforms.uColor.value as THREE.Color;
  expect(0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b).toBeLessThan(0.85);
  expect(mat.uniforms.uOpacity.value as number).toBeLessThanOrEqual(0.4);

  // The box follows the camera and the clock.
  rain.update(3.5, new THREE.Vector3(10, 2, -4));
  expect(mat.uniforms.uTime.value).toBe(3.5);
  expect((mat.uniforms.uCamera.value as THREE.Vector3).toArray()).toEqual([10, 2, -4]);
  expect(mat.uniforms.uBox.value).toBe(RAINGARDEN.rainBox);
  rain.dispose();
});

test('the rain index buffer widens to 32 bits past 16,383 drops', () => {
  const saved = RAINGARDEN.rainDrops;
  try {
    for (const n of [16384, 20000]) {
      RAINGARDEN.rainDrops = n;
      const rain = createRain([]);
      const index = rain.mesh.geometry.index!;
      expect(index.array, `${n} drops`).toBeInstanceOf(Uint32Array);
      expect(index.count).toBe(n * 6);
      expect(index.getX(index.count - 1)).toBe(n * 4 - 1);
      rain.dispose();
    }
    RAINGARDEN.rainDrops = 16383;
    const small = createRain([]);
    expect(small.mesh.geometry.index!.array).toBeInstanceOf(Uint16Array);
    small.dispose();
  } finally {
    RAINGARDEN.rainDrops = saved;
  }
});
