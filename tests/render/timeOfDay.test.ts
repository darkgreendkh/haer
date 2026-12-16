import { expect, test } from 'vitest';
import { sampleGrasslandTime } from '../../src/render/timeOfDay';

test('sampleGrasslandTime transitions smoothly across afternoon, sunset, night and dawn', () => {
  const afternoon = sampleGrasslandTime(0.0);
  const golden = sampleGrasslandTime(0.26);
  const night = sampleGrasslandTime(0.73);
  const wrapA = sampleGrasslandTime(0.999);
  const wrapB = sampleGrasslandTime(0.001);

  expect(afternoon.sunDir.length()).toBeCloseTo(1, 5);
  expect(golden.sunDir.y).toBeLessThan(afternoon.sunDir.y); // lower golden-hour angle
  expect(afternoon.stars).toBe(0);
  expect(night.stars).toBeCloseTo(1, 3);
  expect(night.sunIntensity).toBeLessThan(afternoon.sunIntensity);
  expect(night.shaftOpacity).toBe(0);
  // Cyclic continuity across t = 1 -> 0
  expect(wrapA.horizon.r).toBeCloseTo(wrapB.horizon.r, 1);
  expect(wrapA.zenith.b).toBeCloseTo(wrapB.zenith.b, 1);
});
