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

  // Open slopes along the ridge, the sled slope, the broad flanks and near the summit are snow.
  for (const [x, z] of [[0, 40], [0, 15], [0, -10], [0, -40], [22, 38], [-8, 22], [-30, 0], [30, 10]] as const) {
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
  expect(layout.returnDoor.position[2]).toBeGreaterThan(SNOWPEAK.playableHalfZ - 20);
  expect(sz).toBeLessThan(-SNOWPEAK.playableHalfZ + 20);
});

/** Where the closed railing loop crosses the line z = c (x values, sorted). */
function railingCrossingsAtZ(c: number): number[] {
  const xs: number[] = [];
  for (const [[x0, z0], [x1, z1]] of layout.railings) {
    if ((z0 > c) !== (z1 > c)) xs.push(x0 + ((c - z0) * (x1 - x0)) / (z1 - z0));
  }
  return xs.sort((a, b) => a - b);
}

test('the walkable ridge is about playableHalfX x playableHalfZ (110 x 140 m) and stays inside it', () => {
  const pts = layout.railings.map(([p]) => p);
  const xs = pts.map(([x]) => x);
  const zs = pts.map(([, z]) => z);
  const halfX = SNOWPEAK.playableHalfX;
  const halfZ = SNOWPEAK.playableHalfZ;
  // Inside the playable box, and within 15% of filling it.
  expect(Math.max(...xs.map(Math.abs))).toBeLessThanOrEqual(halfX);
  expect(Math.max(...zs.map(Math.abs))).toBeLessThanOrEqual(halfZ);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.85 * 2 * halfX);
  expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.85 * 2 * halfZ);
  // Measured across the ridge: widest mid-ridge, still broad near the hut and the summit.
  const span = (c: number): number => {
    const x = railingCrossingsAtZ(c);
    expect(x.length, `railing crossings at z = ${c}`).toBe(2);
    return x[1] - x[0];
  };
  expect(span(0)).toBeGreaterThan(0.85 * 2 * halfX);
  expect(span(30)).toBeGreaterThan(0.7 * 2 * halfX);
  expect(span(-30)).toBeGreaterThan(0.7 * 2 * halfX);
  expect(span(layout.returnDoor.position[2])).toBeGreaterThan(40);
  expect(span(layout.summit[2])).toBeGreaterThan(40);
  // The hut sits at the north end and the summit at the south end of the walkable ridge.
  expect(Math.max(...zs) - layout.returnDoor.position[2]).toBeLessThan(15);
  expect(layout.summit[2] - Math.min(...zs)).toBeLessThan(15);
});
