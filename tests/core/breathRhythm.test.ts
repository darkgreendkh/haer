import { expect, test } from 'vitest';
import { BREATH_PERIOD, BreathRhythm, breathWave } from '../../src/core/BreathRhythm';

test('breathWave rises smoothly to 1 at 45% inhale peak and returns to 0', () => {
  expect(breathWave(0)).toBeCloseTo(0, 6);
  expect(breathWave(0.45)).toBeCloseTo(1, 6);
  expect(breathWave(0.9999)).toBeLessThan(0.01);
  // Smooth monotonic rise during inhale and fall during exhale.
  expect(breathWave(0.225)).toBeCloseTo(0.5, 4);
  expect(breathWave(0.725)).toBeCloseTo(0.5, 4);
});

test('BreathRhythm fades in while seated, stays on a 10 s cycle, naturally dissolves after ~2 min, and fades out on stand', () => {
  const b = new BreathRhythm();
  expect(b.update(1, false).active).toBe(0);

  // Fade in over 6 s of sitting.
  let state = b.update(3, true);
  expect(state.active).toBeCloseTo(0.5, 3);
  state = b.update(3, true);
  expect(state.active).toBeCloseTo(1, 3);

  // After 4.5 s of a cycle from phase 0, value hits peak.
  b.reset();
  b.update(0.001, true);
  state = b.update(BREATH_PERIOD * 0.45 - 0.001, true);
  expect(state.value).toBeCloseTo(1, 3);

  // Naturally dissolves after hold (90 s) + fadeOut (20 s).
  for (let i = 0; i < 130; i++) state = b.update(1, true);
  expect(state.active).toBe(0);

  // Standing up fades active out within 3 s.
  b.reset();
  b.update(6, true);
  expect(b.update(1.5, false).active).toBeCloseTo(0.5, 3);
  expect(b.update(2, false).active).toBe(0);
});
