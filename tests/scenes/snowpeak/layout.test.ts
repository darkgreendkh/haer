import { expect, test } from 'vitest';
import { SNOWPEAK } from '../../../src/config';
import { createSnowpeakLayout } from '../../../src/scenes/snowpeak/layout';
import { expectWorldLayout } from '../../helpers/worldChecks';

const layout = createSnowpeakLayout(SNOWPEAK.seed);

test('the layout passes the shared world checks', () => {
  expectWorldLayout(layout, SNOWPEAK.maxWalkSlopeDeg, SNOWPEAK.playableHalfX, SNOWPEAK.playableHalfZ);
  expect(layout.returnDoor.rotY).toBe(0);
  expect(layout.cloudSeaY).toBeCloseTo(layout.summit[1] - SNOWPEAK.cloudSeaDepth, 6);
  expect(layout.railings.length).toBeGreaterThanOrEqual(16);
});

test('the hut deck and rocks are not snow; open slopes are', () => {
  const { deck } = layout.hut;
  const dcx = (deck.min.x + deck.max.x) / 2;
  const dcz = (deck.min.z + deck.max.z) / 2;
  expect(layout.isSnow(dcx, dcz)).toBe(false);
  expect(layout.isSnow(deck.min.x + 0.3, deck.min.z + 0.3)).toBe(false);
  expect(layout.isSnow(deck.max.x - 0.3, deck.max.z - 0.3)).toBe(false);
  expect(layout.isSnow(layout.hut.center[0], layout.hut.center[2])).toBe(false);

  expect(layout.rocks.length).toBeGreaterThanOrEqual(6);
  for (const r of layout.rocks) {
    expect(layout.isSnow(r.x, r.z), `rock at (${r.x.toFixed(1)}, ${r.z.toFixed(1)})`).toBe(false);
  }

  // Open slopes along the ridge, sled slope and near the summit are snow.
  for (const [x, z] of [[0, 35], [0, 15], [0, -10], [0, -32], [13, 35], [-8, 22]] as const) {
    expect(layout.isSnow(x, z), `open slope (${x}, ${z})`).toBe(true);
  }
});

test('the summit is about 18 m above the hut door', () => {
  const doorY = layout.returnDoor.position[1];
  const [sx, sy, sz] = layout.summit;
  expect(sy).toBeCloseTo(layout.heightAt(sx, sz), 3);
  expect(sy - doorY).toBeGreaterThan(16.5);
  expect(sy - doorY).toBeLessThan(19.5);
  // Hut in the north (+Z), summit in the south (-Z).
  expect(layout.returnDoor.position[2]).toBeGreaterThan(35);
  expect(sz).toBeLessThan(-35);
});
