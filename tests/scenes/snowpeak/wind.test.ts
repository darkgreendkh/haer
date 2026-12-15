import * as THREE from 'three';
import { expect, test } from 'vitest';
import { SNOWPEAK } from '../../../src/config';
import { WIND_DIR, createDrift, createPrayerFlags, createWind } from '../../../src/scenes/snowpeak/wind';

const DT = 1 / 60;

test('a gust rises to 3 and settles back to 1 within the gust time', () => {
  const wind = createWind();
  expect(wind.strength.value).toBe(1);

  wind.gust(SNOWPEAK.gustTime);
  // Rises from 1 to 3 within 0.3 s.
  for (let i = 0; i < Math.round(0.15 / DT); i++) wind.update(DT);
  expect(wind.strength.value).toBeGreaterThan(1.3);
  expect(wind.strength.value).toBeLessThan(3);

  for (let i = 0; i < Math.round(0.2 / DT); i++) wind.update(DT);
  expect(wind.strength.value).toBeCloseTo(3, 3);

  // Holds at 3 until the last second (t = gustTime - 1 = 3.0 s).
  for (let i = 0; i < Math.round(2.5 / DT); i++) wind.update(DT);
  expect(wind.strength.value).toBeCloseTo(3, 3);

  // Halfway through the final 1 s settle (t ~ 3.45 s), dropping between 1 and 3.
  for (let i = 0; i < Math.round(0.6 / DT); i++) wind.update(DT);
  expect(wind.strength.value).toBeGreaterThan(1.1);
  expect(wind.strength.value).toBeLessThan(2.9);

  // Past gustTime (t > 4.0 s), settled cleanly back to 1.
  for (let i = 0; i < Math.round(0.7 / DT); i++) wind.update(DT);
  expect(wind.strength.value).toBe(1);
});

test('ringing again during a gust restarts it without stacking', () => {
  const wind = createWind();
  wind.gust(SNOWPEAK.gustTime);

  let peak = 0;
  for (let i = 0; i < Math.round(2.0 / DT); i++) {
    wind.update(DT);
    peak = Math.max(peak, wind.strength.value);
  }
  expect(wind.strength.value).toBeCloseTo(3, 3);

  // Second gust 2 s in: never exceeds 3, and settles SNOWPEAK.gustTime after the second call (not the first).
  wind.gust(SNOWPEAK.gustTime);
  for (let i = 0; i < Math.round(2.5 / DT); i++) {
    wind.update(DT);
    peak = Math.max(peak, wind.strength.value);
  }
  expect(peak).toBeLessThanOrEqual(3 + 1e-6);
  // At 2.5 s after the second gust (4.5 s total — past the first gust's 4 s!), it is still at full strength 3.
  expect(wind.strength.value).toBeCloseTo(3, 3);

  // At 3.5 s after the second gust, settling down.
  for (let i = 0; i < Math.round(1.0 / DT); i++) {
    wind.update(DT);
    peak = Math.max(peak, wind.strength.value);
  }
  expect(wind.strength.value).toBeGreaterThan(1.05);
  expect(wind.strength.value).toBeLessThan(2.95);

  // At 4.1 s after the second gust, back to 1.
  for (let i = 0; i < Math.round(0.65 / DT); i++) {
    wind.update(DT);
    peak = Math.max(peak, wind.strength.value);
  }
  expect(peak).toBeLessThanOrEqual(3 + 1e-6);
  expect(wind.strength.value).toBe(1);
});

test('drift and flags read the shared wind strength', () => {
  const wind = createWind();
  const drift = createDrift(wind);
  const flags = createPrayerFlags([
    [new THREE.Vector3(0, 3, 47), new THREE.Vector3(8, 2.6, 41)],
    [new THREE.Vector3(0, 20.5, -46), new THREE.Vector3(4, 19.2, -42)],
  ], wind);

  expect(drift.points.frustumCulled).toBe(false);
  expect(drift.points.geometry.getAttribute('position').count).toBe(SNOWPEAK.drift);

  const driftMat = drift.points.material as THREE.ShaderMaterial;
  const flagMat = flags.mesh.material as THREE.ShaderMaterial;
  expect(Object.values(driftMat.uniforms)).toContain(wind.strength);
  expect(Object.values(flagMat.uniforms)).toContain(wind.strength);
  expect(driftMat.fragmentShader).toContain('#include <tonemapping_fragment>');
  expect(driftMat.fragmentShader).toContain('#include <colorspace_fragment>');
  expect(flagMat.fragmentShader).toContain('#include <tonemapping_fragment>');
  expect(flagMat.fragmentShader).toContain('#include <colorspace_fragment>');

  // Drift travel advances faster during a gust than in calm wind.
  const cam = new THREE.Vector3(0, 2, 10);
  drift.update(1.0, 1.0, cam);
  const calmTravel = driftMat.uniforms.uTravel.value as number;
  expect(calmTravel).toBeGreaterThan(0);

  wind.gust(4);
  for (let i = 0; i < 30; i++) wind.update(DT); // reach strength = 3
  drift.update(1.0, 2.0, cam);
  const gustStep = (driftMat.uniforms.uTravel.value as number) - calmTravel;
  expect(gustStep).toBeCloseTo(calmTravel * 3, 2);

  flags.update(2.5);
  expect(flagMat.uniforms.uTime.value).toBe(2.5);

  drift.dispose();
  flags.dispose();
});

test('the drift and the flags blow along WIND_DIR, the one wind direction the props spray uses too', () => {
  expect(WIND_DIR.y).toBe(0);
  expect(WIND_DIR.length()).toBeCloseTo(1, 6);
  const wind = createWind();
  const drift = createDrift(wind);
  const flags = createPrayerFlags([[new THREE.Vector3(0, 2, 0), new THREE.Vector3(4, 2, 0)]], wind);
  for (const mat of [drift.points.material, flags.mesh.material] as THREE.ShaderMaterial[]) {
    expect(mat.uniforms.uWindDir.value, 'fed WIND_DIR itself').toBe(WIND_DIR);
    expect(mat.vertexShader).toMatch(/windDir = normalize\( uWindDir \+ vec3\( 0\.0, -?0\.\d+, 0\.0 \) \)/);
    // No direction of its own hard-coded in the shader.
    expect(mat.vertexShader).not.toMatch(/vec3\( 0\.88, -?0\.\d+, -0\.46 \)/);
  }
  drift.dispose();
  flags.dispose();
});
