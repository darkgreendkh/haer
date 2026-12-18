import { afterEach, expect, test } from 'vitest';
import { applySeason, pureSeason, seasonWeightsForDate } from '../../src/core/season';
import { seasonCueFor } from '../../src/audio/seasonCue';

afterEach(() => {
  applySeason(pureSeason('summer'));
  applySeason(pureSeason('summer'), 'starlake');
});

test('an ambience reads the season of the place its scene stands in', () => {
  applySeason(pureSeason('winter'), 'starlake');
  const cue = seasonCueFor('starlake');
  expect(cue?.dominant).toBe('winter');
  expect(cue?.weights.winter).toBe(1);
  expect(seasonCueFor('seaside')?.dominant).toBe('summer');
});

test('the castle hall hears the meadow, and the version moves only when the season does', () => {
  applySeason(seasonWeightsForDate(new Date(2026, 10, 28)));
  const a = seasonCueFor('interior');
  expect(a?.weights.winter).toBeGreaterThan(0);
  expect(a?.weights.autumn).toBeGreaterThan(0);
  expect(seasonCueFor('interior')?.version).toBe(a?.version);
  applySeason(pureSeason('winter'));
  expect(seasonCueFor('interior')?.version).not.toBe(a?.version);
  expect(seasonCueFor('nowhere')).toBeNull();
});
