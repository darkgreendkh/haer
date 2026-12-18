import { expect, test } from 'vitest';
import {
  SEASONS,
  applySeason,
  currentSeason,
  pureSeason,
  resolveSeason,
  seasonLabel,
  seasonUniforms,
  seasonWeightsForDate,
  type SeasonWeights,
} from '../../src/core/season';
import { sanitizeComfort } from '../../src/core/settings';

const sum = (w: SeasonWeights) => SEASONS.reduce((a, s) => a + w[s], 0);

test('mid-season dates are purely that season (northern-hemisphere calendar)', () => {
  expect(seasonWeightsForDate(new Date(2026, 3, 15))).toEqual(pureSeason('spring'));
  expect(seasonWeightsForDate(new Date(2026, 6, 15))).toEqual(pureSeason('summer'));
  expect(seasonWeightsForDate(new Date(2026, 9, 15))).toEqual(pureSeason('autumn'));
  expect(seasonWeightsForDate(new Date(2026, 0, 15))).toEqual(pureSeason('winter'));
  expect(seasonWeightsForDate(new Date(2026, 11, 16))).toEqual(pureSeason('winter'));
});

test('seasons hand over gradually across each boundary, never in one day', () => {
  // Exactly on 1 September: half summer, half autumn.
  const onBoundary = seasonWeightsForDate(new Date(2026, 8, 1));
  expect(onBoundary.summer).toBeCloseTo(0.5, 2);
  expect(onBoundary.autumn).toBeCloseTo(0.5, 2);
  // A few days either side leans but still blends.
  const before = seasonWeightsForDate(new Date(2026, 7, 29));
  const after = seasonWeightsForDate(new Date(2026, 8, 4));
  expect(before.summer).toBeGreaterThan(0.5);
  expect(before.autumn).toBeGreaterThan(0);
  expect(after.autumn).toBeGreaterThan(0.5);
  expect(after.summer).toBeGreaterThan(0);
  // Day to day the weights move by a small step only.
  let prev = seasonWeightsForDate(new Date(2026, 7, 20));
  for (let d = 21; d <= 45; d++) {
    const w = seasonWeightsForDate(new Date(2026, 7, d));
    expect(Math.abs(w.autumn - prev.autumn)).toBeLessThan(0.2);
    prev = w;
  }
});

test('the winter-to-spring boundary blends across the turn of the year correctly', () => {
  const w = seasonWeightsForDate(new Date(2027, 1, 27)); // late February
  expect(w.winter).toBeGreaterThan(0.5);
  expect(w.spring).toBeGreaterThan(0);
  const dec = seasonWeightsForDate(new Date(2026, 10, 29)); // late November
  expect(dec.autumn).toBeGreaterThan(0.5);
  expect(dec.winter).toBeGreaterThan(0);
});

test('weights always sum to one', () => {
  for (let day = 0; day < 366; day += 3) {
    expect(sum(seasonWeightsForDate(new Date(2028, 0, 1 + day)))).toBeCloseTo(1, 6);
  }
});

test('a pinned season ignores the calendar', () => {
  expect(resolveSeason('autumn', new Date(2026, 3, 15))).toEqual(pureSeason('autumn'));
  expect(resolveSeason('auto', new Date(2026, 3, 15))).toEqual(pureSeason('spring'));
});

test('season labels are quiet two-character phrases', () => {
  expect(seasonLabel('auto', new Date(2026, 11, 16))).toBe('初冬');
  expect(seasonLabel('auto', new Date(2026, 6, 1))).toBe('盛夏');
  expect(seasonLabel('spring')).toBe('春日');
});

test('applySeason writes the blended look into the shared uniforms', () => {
  applySeason(pureSeason('winter'));
  expect(seasonUniforms.uSnowCover.value).toBeCloseTo(1, 6);
  expect(seasonUniforms.uFlowerDensity.value).toBeCloseTo(0, 6);
  expect(currentSeason().snowFall).toBeGreaterThan(0);
  expect(currentSeason().butterflies).toBe(0);

  applySeason(pureSeason('autumn'));
  expect(seasonUniforms.uSnowCover.value).toBe(0);
  expect(currentSeason().geese).toBe(1);
  expect(currentSeason().leafFall).toBeGreaterThan(0);

  // A half-and-half blend lands between the two.
  applySeason({ spring: 0, summer: 0, autumn: 0.5, winter: 0.5 });
  expect(seasonUniforms.uSnowCover.value).toBeCloseTo(0.5, 6);
  expect(currentSeason().dominant === 'autumn' || currentSeason().dominant === 'winter').toBe(true);

  applySeason(pureSeason('summer'));
  expect(seasonUniforms.uGrassHeight.value).toBe(1);
  expect(seasonUniforms.uPetalMix.value).toBe(0);
});

test('comfort settings keep a valid season per place and default to the calendar', () => {
  expect(sanitizeComfort({}).seasons).toEqual({ grassland: 'auto', raingarden: 'auto', seaside: 'auto', snowpeak: 'auto', starlake: 'auto' });
  const pinned = sanitizeComfort({ seasons: { starlake: 'summer', grassland: 'monsoon' } as never }).seasons;
  expect(pinned.starlake).toBe('summer');
  expect(pinned.grassland).toBe('auto');
  expect(pinned.seaside).toBe('auto');
});

test('an older save with one season for everywhere carries it to every place', () => {
  const s = sanitizeComfort({ season: 'winter' } as never).seasons;
  expect(Object.values(s)).toEqual(['winter', 'winter', 'winter', 'winter', 'winter']);
  // A place saved on its own wins over the old shared choice.
  expect(sanitizeComfort({ season: 'winter', seasons: { starlake: 'summer' } } as never).seasons.starlake).toBe('summer');
  expect('season' in sanitizeComfort({ season: 'winter' } as never)).toBe(false);
});
