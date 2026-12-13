import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LIGHTING } from '../../src/config';
import { createPaintedMaterial } from '../../src/render/painted';
import { STYLE_PRESETS } from '../../src/render/style';
import { createRampData } from '../../src/render/textures';

const sunDir = new THREE.Vector3(...LIGHTING.sunDirection).normalize();
/** Ramp value MeshToon's getGradientIrradiance would sample for a face normal (coord = N.L * 0.5 + 0.5). */
function band(ramp: Uint8Array, normal: THREE.Vector3): number {
  return ramp[Math.round((normal.dot(sunDir) * 0.5 + 0.5) * (ramp.length - 1))];
}

for (const [name, p] of Object.entries(STYLE_PRESETS)) {
  test(`preset ${name}: box faces split into lit / mid-or-lit / darkest bands`, () => {
    const ramp = createRampData(p.bands, p.softness);
    const darkest = ramp[0];
    expect(band(ramp, new THREE.Vector3(0, 1, 0))).toBe(255); // roof
    expect(band(ramp, new THREE.Vector3(1, 0, 0))).toBe(255); // sun side
    expect(band(ramp, new THREE.Vector3(-1, 0, 0))).toBe(darkest); // away from the sun
    const front = band(ramp, new THREE.Vector3(0, 0, 1)); // faces spawn
    expect(front).toBeGreaterThan(darkest);
  });
}

test('cast shadows dim direct light to the darkest ramp level, not to black', () => {
  const darkest = createRampData(3, 0)[0] / 255;
  expect(1 - LIGHTING.shadowIntensity).toBeCloseTo(darkest, 1);
});

test('painted materials render front faces into the shadow map so away faces are reliably shadowed', () => {
  expect(createPaintedMaterial({}).shadowSide).toBe(THREE.FrontSide);
  expect(LIGHTING.shadowNormalBias).toBeGreaterThan(0);
});
