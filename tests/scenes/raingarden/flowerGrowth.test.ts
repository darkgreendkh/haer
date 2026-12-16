import { expect, test } from 'vitest';
import { flowerGrowthStage } from '../../../src/scenes/raingarden/greenhouse';

const DAY = 86_400_000;

test('greenhouse flower grows steadily over real days and never wilts', () => {
  const t0 = Date.UTC(2026, 4, 1, 10, 0, 0);
  expect(flowerGrowthStage(null, t0)).toBe(0);
  expect(flowerGrowthStage(t0, t0)).toBe(1);
  expect(flowerGrowthStage(t0, t0 + 0.5 * DAY)).toBe(1);
  expect(flowerGrowthStage(t0, t0 + 1.2 * DAY)).toBe(2);
  expect(flowerGrowthStage(t0, t0 + 3.1 * DAY)).toBe(3);
  expect(flowerGrowthStage(t0, t0 + 5.0 * DAY)).toBe(4);
  // Still in full bloom months later — never withers or punishes absence.
  expect(flowerGrowthStage(t0, t0 + 180 * DAY)).toBe(4);
});
