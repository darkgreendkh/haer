import { expect, test } from 'vitest';
import { clampDt, computeViewport } from '../../src/core/Engine';

test('clampDt clamps huge and negative gaps', () => {
  expect(clampDt(5)).toBe(0.1);
  expect(clampDt(-1)).toBe(0);
  expect(clampDt(0.016)).toBeCloseTo(0.016);
});
test('computeViewport caps pixel ratio and keeps aspect', () => {
  expect(computeViewport(3840, 2160, 3)).toEqual({ width: 3840, height: 2160, pixelRatio: 2, aspect: 3840 / 2160 });
  expect(computeViewport(0, 0, 1)).toEqual({ width: 1, height: 1, pixelRatio: 1, aspect: 1 });
});
