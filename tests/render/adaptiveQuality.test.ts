import { expect, test } from 'vitest';
import { AdaptiveQuality } from '../../src/render/AdaptiveQuality';

test('AdaptiveQuality steps down under sustained slow frames and recovers when smooth', () => {
  const aq = new AdaptiveQuality();
  expect(aq.current.tier).toBe(0);

  // Sustained 33 ms (~30 FPS) frames for 4 seconds -> steps down from tier 0.
  let dropped = false;
  for (let i = 0; i < 140; i++) {
    if (aq.update(0.033).changed) dropped = true;
  }
  expect(dropped).toBe(true);
  expect(aq.current.tier).toBeGreaterThan(0);
  expect(aq.current.pixelRatioScale).toBeLessThan(1);

  // Sustained 10 ms (~100 FPS) frames -> recovers back toward tier 0.
  const tierAfterDrop = aq.current.tier;
  for (let i = 0; i < 800; i++) aq.update(0.01);
  expect(aq.current.tier).toBeLessThan(tierAfterDrop);
});
