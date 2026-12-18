import {
  blendSeasonTable,
  createSeasonSurfaceUniforms,
  currentSeason,
  seasonVersion,
  writeSurfaceSeason,
  type SeasonLookOf,
  type SeasonName,
  type SeasonSurfaceUniforms,
  type SeasonValue,
  type SurfaceSeasonProfile,
} from '../../core/season';

/** One world's season: its painted surfaces' uniforms and its own blended numbers and colours. */
export interface WorldSeason<T extends Record<string, SeasonValue>> {
  readonly uniforms: SeasonSurfaceUniforms;
  readonly look: SeasonLookOf<T>;
  /**
   * Re-blends both tables if the season moved since the last call; true when it did (and on the first call, so the
   * world applies its look once). Cheap otherwise.
   */
  refresh(): boolean;
}

/**
 * L6 for a world behind the magic door. `surface` is how its ground, leaves, flowers and snow look in each season,
 * `table` everything else it varies (light, rain, fireflies…). Both follow the one calendar season (core/season),
 * blended the same way the grassland is, so every world turns together.
 */
export function createWorldSeason<T extends Record<string, SeasonValue>>(
  surface: Record<SeasonName, SurfaceSeasonProfile>,
  table: Record<SeasonName, T>,
  opts: { greenOnly?: boolean } = {},
): WorldSeason<T> {
  const uniforms = createSeasonSurfaceUniforms();
  uniforms.uGroundGreenOnly.value = opts.greenOnly === false ? 0 : 1;
  const look = blendSeasonTable(table, currentSeason().weights);
  let seen = -1;
  const refresh = (): boolean => {
    const v = seasonVersion();
    if (v === seen) return false;
    seen = v;
    const w = currentSeason().weights;
    writeSurfaceSeason(uniforms, surface, w);
    blendSeasonTable(table, w, look);
    return true;
  };
  // Blend now so the first compile already sees the season, but let the world's first refresh() report it too.
  refresh();
  seen = -1;
  return { uniforms, look, refresh };
}
