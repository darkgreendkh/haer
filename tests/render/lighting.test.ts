import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LIGHTING } from '../../src/config';
import { createPaintedMaterial } from '../../src/render/painted';
import { STYLE_PRESETS } from '../../src/render/style';
import { createRampData } from '../../src/render/textures';
import { createSunLight } from '../../src/scenes/grassland/GrasslandScene';

const sun = createSunLight();
/** Unit vector from the target toward the light, as three's DirectionalLight uses it. */
const sunDir = sun.position.clone().sub(sun.target.position).normalize();

/** Ramp value MeshToon's getGradientIrradiance would sample for a face normal (coord = N.L * 0.5 + 0.5). */
function band(ramp: Uint8Array, normal: THREE.Vector3): number {
  return ramp[Math.round((normal.dot(sunDir) * 0.5 + 0.5) * (ramp.length - 1))];
}

for (const [name, p] of Object.entries(STYLE_PRESETS)) {
  test(`preset ${name}: box faces split into lit / middle / darkest bands`, () => {
    const ramp = createRampData(p.bands, p.softness);
    const darkest = ramp[0];
    expect(band(ramp, new THREE.Vector3(0, 1, 0))).toBe(255); // roof
    expect(band(ramp, new THREE.Vector3(1, 0, 0))).toBe(255); // sun side
    expect(band(ramp, new THREE.Vector3(-1, 0, 0))).toBe(darkest); // away from the sun
    const front = band(ramp, new THREE.Vector3(0, 0, 1)); // faces spawn
    if (p.bands >= 3) {
      // Exactly the hard middle level, i.e. outside the soft transitions on either side.
      expect(front).toBe(createRampData(p.bands, 0)[128]);
    } else {
      expect(front).toBeGreaterThan(darkest);
    }
  });
}

test('cast shadows dim direct light to the darkest ramp level, not to black', () => {
  const darkest = createRampData(3, 0)[0] / 255;
  expect(sun.shadow.intensity).toBe(LIGHTING.shadowIntensity);
  expect(1 - sun.shadow.intensity).toBeCloseTo(darkest, 1);
});

test('shadow biases avoid acne: negative depth bias, normal bias of at least a quarter texel', () => {
  const cam = sun.shadow.camera;
  const texel = (cam.right - cam.left) / sun.shadow.mapSize.x;
  expect(sun.shadow.bias).toBeLessThan(0);
  expect(sun.shadow.normalBias).toBeGreaterThanOrEqual(0.25 * texel);
});

test('painted materials keep three default shadow side (closed meshes cast from back faces)', () => {
  expect(createPaintedMaterial({}).shadowSide).toBeNull();
});
