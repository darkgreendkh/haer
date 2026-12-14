import { expect, test } from 'vitest';
import { WORLD } from '../../../src/config';
import { mulberry32 } from '../../../src/core/random';
import { castleRoute } from '../../../src/scenes/grassland/castle/route';
import { createHeightFn } from '../../../src/scenes/grassland/terrain';

// Wall-clock check: run with PERF_TESTS=1 (skipped by default; flaky under parallel test load).
test.skipIf(!import.meta.env.PERF_TESTS)('heightAt stays cheap near the loop (grass calls it per blade)', () => {
  const h = createHeightFn(WORLD.seed);
  const rand = mulberry32(5);
  const xs: number[] = [], zs: number[] = [];
  for (let i = 0; i < 6144; i++) {
    const p = castleRoute.pointAt(rand() * castleRoute.length);
    const a = rand() * Math.PI * 2, d = rand() * 60;
    xs.push(p.x + Math.cos(a) * d);
    zs.push(p.z + Math.sin(a) * d);
  }
  let sink = 0;
  for (let i = 0; i < 6144; i++) sink += h(xs[i], zs[i]); // warm up
  let best = Infinity;
  for (let rep = 0; rep < 5; rep++) {
    const t = performance.now();
    for (let i = 0; i < 6144; i++) sink += h(xs[i], zs[i]);
    best = Math.min(best, ((performance.now() - t) * 1000) / 6144);
  }
  expect(Number.isFinite(sink)).toBe(true);
  // Measured about 0.26 us alone (was about 0.9 with the unconditional 32+4 distanceTo); the bound is loose for loaded CI.
  expect(best).toBeLessThan(0.7);
});
