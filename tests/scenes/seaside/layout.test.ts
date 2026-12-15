import { expect, test } from 'vitest';
import { SEASIDE } from '../../../src/config';
import { createSeasideLayout } from '../../../src/scenes/seaside/layout';
import { expectWorldLayout } from '../../helpers/worldChecks';

test('walkable paths start at the spawn, stay in the playable area and are never steeper than the limit; the return doorway is clear', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  expectWorldLayout(layout, SEASIDE.maxWalkSlopeDeg, SEASIDE.playableHalfX, SEASIDE.playableHalfZ);
});

test('the return door has the same doorway as the magic door', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  expect(layout.returnDoor.rotY).toBe(0);
});

test('every path stays above the sea, and the town has 10 to 14 houses', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  for (const [name, pts] of Object.entries(layout.paths)) {
    for (const [, y] of pts) expect(y, `${name} y=${y}`).toBeGreaterThan(layout.seaLevel);
  }

  expect(layout.houses.length).toBeGreaterThanOrEqual(10);
  expect(layout.houses.length).toBeLessThanOrEqual(14);
});
