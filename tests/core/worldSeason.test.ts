import * as THREE from 'three';
import { afterEach, expect, test } from 'vitest';
import { SEASON_PLACES, applySeason, blendSeasonTable, pureSeason, rgb, seasonPlaceOf, seasonUniforms, seasonWeightsOf } from '../../src/core/season';
import { createPaintedMaterial } from '../../src/render/painted';
import { seasonalize } from '../../src/render/seasonalPainted';
import { RAINGARDEN_SEASON, RAINGARDEN_SURFACE } from '../../src/scenes/raingarden/season';
import { SEASIDE_SEASON, SEASIDE_SURFACE } from '../../src/scenes/seaside/season';
import { SNOWPEAK_SEASON, SNOWPEAK_SURFACE } from '../../src/scenes/snowpeak/season';
import { STARLAKE_SEASON, STARLAKE_SURFACE } from '../../src/scenes/starlake/season';
import { createWorldSeason } from '../../src/scenes/world/worldSeason';

afterEach(() => {
  for (const place of SEASON_PLACES) applySeason(pureSeason('summer'), place);
});

test('a season table blends numbers as numbers and triples as colours', () => {
  const table = {
    spring: { a: 0, c: rgb(0, 0, 0) },
    summer: { a: 1, c: rgb(1, 1, 1) },
    autumn: { a: 2, c: rgb(1, 0, 0) },
    winter: { a: 4, c: rgb(0, 0, 1) },
  };
  const look = blendSeasonTable(table, { spring: 0, summer: 0, autumn: 0.5, winter: 0.5 });
  expect(look.a).toBeCloseTo(3, 6);
  expect(look.c).toBeInstanceOf(THREE.Color);
  expect(look.c.toArray()).toEqual([0.5, 0, 0.5]);
});

test('a world re-blends only when its own season moves, and reports its first look', () => {
  const s = createWorldSeason('starlake', STARLAKE_SURFACE, STARLAKE_SEASON);
  expect(s.refresh()).toBe(true);
  expect(s.refresh()).toBe(false);
  expect(s.look.fireflies).toBe(1);

  // Another place turning leaves the lake alone.
  applySeason(pureSeason('winter'));
  applySeason(pureSeason('autumn'), 'raingarden');
  expect(s.refresh()).toBe(false);
  expect(s.look.fireflies).toBe(1);

  applySeason(pureSeason('winter'), 'starlake');
  expect(s.refresh()).toBe(true);
  expect(s.look.fireflies).toBe(0);
  expect(s.look.snow).toBeGreaterThan(0);
  expect(s.uniforms.uSnowCover.value).toBeCloseTo(0.8, 6);
});

test("each world keeps its own surface uniforms, apart from the grassland's", () => {
  for (const place of SEASON_PLACES) applySeason(pureSeason('winter'), place);
  const garden = createWorldSeason('raingarden', RAINGARDEN_SURFACE, RAINGARDEN_SEASON);
  const peak = createWorldSeason('snowpeak', SNOWPEAK_SURFACE, SNOWPEAK_SEASON);
  expect(garden.uniforms).not.toBe(seasonUniforms);
  expect(garden.uniforms.uSnowCover.value).toBeCloseTo(0.62, 6);
  expect(seasonUniforms.uSnowCover.value).toBeCloseTo(1, 6);
  // The summit is white all year: its season never recolours the ridge.
  expect(peak.uniforms.uSnowCover.value).toBe(0);
  expect(peak.uniforms.uGroundTintMix.value).toBe(0);
  // Only green ground takes a world's tint (paths, sand and cobbles keep theirs); the meadow is all green anyway.
  expect(garden.uniforms.uGroundGreenOnly.value).toBe(1);
  expect(seasonUniforms.uGroundGreenOnly.value).toBe(0);
});

test('summer is every world as first painted', () => {
  for (const [place, surface, table] of [
    ['raingarden', RAINGARDEN_SURFACE, RAINGARDEN_SEASON],
    ['seaside', SEASIDE_SURFACE, SEASIDE_SEASON],
    ['starlake', STARLAKE_SURFACE, STARLAKE_SEASON],
    ['snowpeak', SNOWPEAK_SURFACE, SNOWPEAK_SEASON],
  ] as const) {
    const s = createWorldSeason(place, surface, table as never);
    const u = s.uniforms;
    expect(u.uSnowCover.value).toBe(0);
    expect(u.uGroundTintMix.value).toBe(0);
    expect(u.uFoliageMix.value).toBe(0);
    expect(u.uAutumnLeaves.value).toBe(0);
    expect(u.uBlossom.value).toBe(0);
    expect(u.uPetalMix.value).toBe(0);
  }
});

test('seasonalize swaps plain painted materials only', () => {
  const s = createWorldSeason('seaside', SEASIDE_SURFACE, SEASIDE_SEASON);
  const root = new THREE.Group();
  const painted = new THREE.Mesh(new THREE.BoxGeometry(), createPaintedMaterial({ vertexColors: true }));
  const basic = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  root.add(painted, basic);
  seasonalize(root, 'snowcap', s.uniforms);
  const swapped = painted.material as THREE.MeshToonMaterial;
  expect(swapped.customProgramCacheKey()).toBe('painted-season-snowcap');
  expect(swapped.vertexColors).toBe(true);
  expect(basic.material).toBeInstanceOf(THREE.MeshBasicMaterial);

  const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: 'varying float vPaintedWorldNY;\n#include <gradientmap_pars_fragment>\n#include <color_fragment>\n#include <opaque_fragment>' };
  swapped.onBeforeCompile(shader as never, null as never);
  expect(shader.uniforms.uSnowCover).toBe(s.uniforms.uSnowCover);
  expect(shader.fragmentShader).toContain('#define SEASON_SNOW_ONLY');
});

test('a pinned season stays with its place: the lake keeps its summer night under a snowed-in meadow', () => {
  applySeason(pureSeason('winter'));
  applySeason(pureSeason('summer'), 'starlake');
  const lake = createWorldSeason('starlake', STARLAKE_SURFACE, STARLAKE_SEASON);
  lake.refresh();
  expect(seasonUniforms.uSnowCover.value).toBeCloseTo(1, 6);
  expect(lake.uniforms.uSnowCover.value).toBe(0);
  expect(lake.look.fireflies).toBe(1);
  expect(seasonWeightsOf('starlake').summer).toBe(1);
  expect(seasonWeightsOf('grassland').winter).toBe(1);
});

test("the castle hall's settings turn the meadow outside; unknown scenes have no season", () => {
  expect(seasonPlaceOf('interior')).toBe('grassland');
  expect(seasonPlaceOf('starlake')).toBe('starlake');
  expect(seasonPlaceOf('nowhere')).toBeNull();
});
