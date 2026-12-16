import { expect, test } from 'vitest';
import { macroWindWave, sampleWindGust, updateGlobalWind, windUniforms } from '../../src/core/WindField';

test('macroWindWave stays in [0, 1] and syncs gently toward breath rhythm while seated', () => {
  for (let t = 0; t < 40; t += 0.5) {
    const w = macroWindWave(t);
    expect(w).toBeGreaterThanOrEqual(0);
    expect(w).toBeLessThanOrEqual(1);
  }
  const natural = macroWindWave(1.2);
  const synced = macroWindWave(1.2, { active: 1, phase: 0.45, value: 1 });
  expect(synced).toBeGreaterThan(natural);
  expect(synced).toBeCloseTo(natural + (1 - natural) * 0.85, 5);
});

test('sampleWindGust stays in [0, 1] and updateGlobalWind updates the shared uniform', () => {
  const frame = updateGlobalWind(5.5, { active: 1, phase: 0.45, value: 1 });
  expect(windUniforms.uMacroGust.value).toBeCloseTo(frame.macro, 6);
  for (const [x, z] of [[0, 0], [15, -20], [-40, 32], [80, 12]]) {
    const g = frame.gustAt(x, z);
    expect(g).toBeGreaterThanOrEqual(0);
    expect(g).toBeLessThanOrEqual(1);
    expect(g).toBeCloseTo(sampleWindGust(x, z, 5.5, frame.macro), 6);
  }
});
