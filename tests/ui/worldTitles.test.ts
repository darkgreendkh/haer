import { expect, test } from 'vitest';
import { TITLE_SHOW_SECONDS, WORLD_TITLES, WorldTitleTracker } from '../../src/ui/worldTitles';

test('WorldTitleTracker greets each world once and fades out after TITLE_SHOW_SECONDS', () => {
  const tracker = new WorldTitleTracker();
  // Silent initial boot marks grassland seen without showing a banner.
  expect(tracker.onArrive('grassland', true)).toBeNull();
  expect(tracker.onArrive('grassland', false)).toBeNull();

  // First arrival at seaside reveals its title once.
  const title = tracker.onArrive('seaside', false);
  expect(title).toEqual(WORLD_TITLES.seaside);
  expect(tracker.update(TITLE_SHOW_SECONDS * 0.5)).toEqual(WORLD_TITLES.seaside);
  expect(tracker.update(TITLE_SHOW_SECONDS)).toBeNull();

  // Second arrival does not repeat.
  expect(tracker.onArrive('seaside', false)).toBeNull();
});
