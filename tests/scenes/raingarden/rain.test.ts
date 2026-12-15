import * as THREE from 'three';
import { expect, test } from 'vitest';
import { RAINGARDEN } from '../../../src/config';
import { createRaingardenLayout } from '../../../src/scenes/raingarden/layout';
import { createRain } from '../../../src/scenes/raingarden/rain';

const layout = createRaingardenLayout(RAINGARDEN.seed);

test('rain is clipped inside the greenhouse and isSheltered matches it', () => {
  const { interior, door } = layout.greenhouse;
  const rain = createRain([interior]);
  expect(rain.shelterUniform.length).toBe(2);
  expect(rain.shelterUniform[0].equals(interior.min)).toBe(true);
  expect(rain.shelterUniform[1].equals(interior.max)).toBe(true);
  const mat = rain.mesh.material as THREE.ShaderMaterial;
  expect(mat.uniforms.uShelters.value).toBe(rain.shelterUniform);
  expect(mat.fragmentShader).toContain('discard');

  const centre = interior.getCenter(new THREE.Vector3());
  expect(layout.isSheltered(centre)).toBe(true);
  const [dx, dy, dz] = door.position;
  const outside = new THREE.Vector3(dx - Math.sin(door.rotY), dy + 1.2, dz - Math.cos(door.rotY));
  expect(layout.isSheltered(outside)).toBe(false);
  const [sx, sy, sz] = layout.shed.center;
  expect(layout.isSheltered({ x: sx, y: sy, z: sz })).toBe(false);
  expect(layout.isSheltered({ x: layout.pond.center[0] + 8, y: 1, z: layout.pond.center[1] })).toBe(false);
  expect(layout.isSheltered({ x: 0, y: 1, z: 0 })).toBe(false);
  rain.dispose();
});

test('rain is one draw call that never gets culled', () => {
  const rain = createRain([layout.greenhouse.interior]);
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
