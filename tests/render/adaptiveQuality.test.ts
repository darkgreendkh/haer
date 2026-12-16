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

test('AdaptiveQuality recovers on a 60 Hz display (vsync-capped 16.7 ms frames)', () => {
  const aq = new AdaptiveQuality();
  for (let i = 0; i < 140; i++) aq.update(0.033);
  expect(aq.current.tier).toBeGreaterThan(0);
  for (let i = 0; i < 60 * 20; i++) aq.update(1 / 60);
  expect(aq.current.tier).toBe(0);
});

test('AdaptiveQuality waits longer after each step up that could not hold', () => {
  const aq = new AdaptiveQuality();
  const run = (dt: number, seconds: number): number => {
    let changes = 0;
    for (let t = 0; t < seconds; t += dt) if (aq.update(dt).changed) changes++;
    return changes;
  };
  run(0.033, 4); // down to tier 1
  expect(aq.current.tier).toBe(1);
  run(1 / 60, 7); // back up after the 5 s hold
  expect(aq.current.tier).toBe(0);
  run(0.033, 4); // relapse: down again, next wait doubles to 10 s
  expect(aq.current.tier).toBe(1);
  run(1 / 60, 7);
  expect(aq.current.tier).toBe(1);
  run(1 / 60, 5);
  expect(aq.current.tier).toBe(0);
});
