import { expect, test } from 'vitest';
import { InscriptionDirector, SEAT_INSCRIPTIONS } from '../../src/ui/inscriptions';

test('inscription director reveals a quiet line after settling and fades it cleanly', () => {
  const dir = new InscriptionDirector();

  // Hidden before sitting or during the initial settle pause.
  expect(dir.update(1, null, true)).toBeNull();
  expect(dir.update(2.0, 'grassland-meadow', true)).toBeNull();
  expect(dir.update(2.0, 'grassland-meadow', true)).toBeNull();

  // Appears after ~4.6 s of calm sitting (once the 4 s sit hint has gone).
  const first = dir.update(0.8, 'grassland-meadow', true);
  expect(first).toBe(SEAT_INSCRIPTIONS['grassland-meadow'][0]);

  // Stays the same line during display window, then fades away.
  expect(dir.update(4.0, 'grassland-meadow', true)).toBe(first);
  expect(dir.update(5.0, 'grassland-meadow', true)).toBeNull();

  // Sitting down again advances gently to the next line.
  expect(dir.update(0.1, null, true)).toBeNull();
  const second = dir.update(4.8, 'grassland-meadow', true);
  expect(second).toBe(SEAT_INSCRIPTIONS['grassland-meadow'][1]);

  // Respects the user toggle.
  expect(dir.update(0.2, 'grassland-meadow', false)).toBeNull();
});

test('the inscription never overlaps the 4 s sit hint', async () => {
  const { SIT_HINT_DURATION } = await import('../../src/ui/Onboarding');
  const { SETTLE_DELAY } = await import('../../src/ui/inscriptions');
  expect(SETTLE_DELAY).toBeGreaterThan(SIT_HINT_DURATION);
});

test('a seat speaks of the season it looks at, and keeps its base lines in summer', async () => {
  const { SEASON_SEAT_INSCRIPTIONS, seatLines } = await import('../../src/ui/inscriptions');
  const dir = new InscriptionDirector();
  expect(dir.update(4.8, 'grassland-meadow', true, 'winter')).toBe(SEASON_SEAT_INSCRIPTIONS['grassland-meadow'].winter![0]);
  dir.reset();
  expect(dir.update(4.8, 'grassland-meadow', true, 'summer')).toBe(SEAT_INSCRIPTIONS['grassland-meadow'][0]);
  // A seat with no lines for that season (the snow peak) keeps its own.
  expect(seatLines('snowpeak-deck', 'winter')).toBe(SEAT_INSCRIPTIONS['snowpeak-deck']);
  for (const [seat, bySeason] of Object.entries(SEASON_SEAT_INSCRIPTIONS)) {
    expect(SEAT_INSCRIPTIONS[seat], seat).toBeDefined();
    for (const lines of Object.values(bySeason)) expect(lines!.length).toBeGreaterThanOrEqual(2);
  }
});
