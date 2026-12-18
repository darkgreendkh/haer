import {
  dominantSeason, seasonPlaceOf, seasonVersionOf, seasonWeightsOf,
  type SeasonName, type SeasonWeights,
} from '../core/season';

/**
 * L6 sound hook: the season of the place a scene stands in, for an ambience to shape itself by (winter wind, autumn
 * geese, spring birdsong). Nothing here makes sound; an ambience reads it in its update().
 *
 *   const cue = seasonCueFor(scene.id);
 *   if (cue && cue.version !== seen) { seen = cue.version; wind.gain = base * (1 + 0.4 * cue.weights.winter); }
 *
 * Weights cross-fade over the 14 days around each boundary and over the 4 s a settings change eases in, so a layer
 * that follows them turns with the picture. `version` moves whenever they do.
 */
export interface SeasonCue {
  /** Spring, summer, autumn and winter shares, summing to 1. */
  readonly weights: Readonly<SeasonWeights>;
  /** The largest share. */
  readonly dominant: SeasonName;
  /** Bumped each time this place's weights change: compare to skip work in a frame where nothing moved. */
  readonly version: number;
}

/** The season cue for `sceneId`: the castle hall hears the meadow it walks in; a place without seasons gets null. */
export function seasonCueFor(sceneId: string): SeasonCue | null {
  const place = seasonPlaceOf(sceneId);
  if (!place) return null;
  const weights = seasonWeightsOf(place);
  return { weights, dominant: dominantSeason(weights), version: seasonVersionOf(place) };
}
