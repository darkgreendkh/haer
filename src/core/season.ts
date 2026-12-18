import * as THREE from 'three';

/**
 * L6 seasons. The grassland follows the real calendar (meteorological seasons, northern hemisphere): come back a
 * few weeks later and the meadow has moved on without you. Seasons cross-fade over SEASON_BLEND_DAYS around each
 * boundary, so no single day flips the world. Everything a season changes is a blend of four profiles written
 * into shared uniforms, so a pinned season (comfort settings) can change live without rebuilding the scene.
 */
export type SeasonName = 'spring' | 'summer' | 'autumn' | 'winter';
export type SeasonPreference = 'auto' | SeasonName;
export const SEASONS: readonly SeasonName[] = ['spring', 'summer', 'autumn', 'winter'];

export interface SeasonWeights {
  spring: number;
  summer: number;
  autumn: number;
  winter: number;
}

/** Days over which one season hands over to the next (half before the boundary, half after). */
export const SEASON_BLEND_DAYS = 14;

/** Season starting on the first of each boundary month (0-based months): Mar, Jun, Sep, Dec. */
const BOUNDARIES: ReadonlyArray<readonly [number, SeasonName]> = [
  [2, 'spring'],
  [5, 'summer'],
  [8, 'autumn'],
  [11, 'winter'],
];

const DAY_MS = 86_400_000;

export function isSeasonName(v: unknown): v is SeasonName {
  return v === 'spring' || v === 'summer' || v === 'autumn' || v === 'winter';
}

export function pureSeason(name: SeasonName): SeasonWeights {
  return { spring: 0, summer: 0, autumn: 0, winter: 0, [name]: 1 };
}

function smooth01(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/** Season weights (summing to 1) for a local calendar date. */
export function seasonWeightsForDate(date: Date): SeasonWeights {
  const y = date.getFullYear();
  const t = date.getTime();
  // Boundaries from last December to next March cover every date of this year with a neighbour on each side.
  const marks: Array<{ at: number; season: SeasonName }> = [{ at: new Date(y - 1, 11, 1).getTime(), season: 'winter' }];
  for (const [m, s] of BOUNDARIES) marks.push({ at: new Date(y, m, 1).getTime(), season: s });
  marks.push({ at: new Date(y + 1, 2, 1).getTime(), season: 'spring' });

  let i = 0;
  while (i + 1 < marks.length && marks[i + 1].at <= t) i++;
  const cur = marks[i];
  const next = marks[i + 1];
  const prev = marks[i - 1];
  const half = (SEASON_BLEND_DAYS / 2) * DAY_MS;
  const w = pureSeason(cur.season);
  if (next && next.at - t < half) {
    const u = smooth01((t - (next.at - half)) / (2 * half));
    w[cur.season] = 1 - u;
    w[next.season] += u;
  } else if (prev && t - cur.at < half) {
    const u = smooth01((t - (cur.at - half)) / (2 * half));
    w[cur.season] = u;
    w[prev.season] += 1 - u;
  }
  return w;
}

export function resolveSeason(pref: SeasonPreference, date: Date = new Date()): SeasonWeights {
  return pref === 'auto' ? seasonWeightsForDate(date) : pureSeason(pref);
}

export function dominantSeason(w: SeasonWeights): SeasonName {
  let best: SeasonName = 'spring';
  for (const s of SEASONS) if (w[s] > w[best]) best = s;
  return best;
}

const MONTH_LABELS = ['隆冬', '冬末', '初春', '仲春', '暮春', '初夏', '盛夏', '夏末', '初秋', '仲秋', '深秋', '初冬'];
const PINNED_LABELS: Record<SeasonName, string> = { spring: '春日', summer: '夏日', autumn: '秋日', winter: '冬日' };

/** A two-character season phrase for quiet copy: the calendar's (初冬, 盛夏…) or the pinned season's (春日…). */
export function seasonLabel(pref: SeasonPreference, date: Date = new Date()): string {
  return pref === 'auto' ? MONTH_LABELS[date.getMonth()] : PINNED_LABELS[pref];
}

// ---------------------------------------------------------------------------------------------------------------
// Profiles: one storybook page per season, blended by weight. Summer is the meadow as it was first painted.
// Colours are hex (sRGB) and become linear THREE.Colors; multipliers are plain linear factors.
// ---------------------------------------------------------------------------------------------------------------

/**
 * What a season does to painted surfaces (ground, foliage, flowers, snow). The grassland and each small world keep
 * their own table of these and their own uniform set (createSeasonSurfaceUniforms), so a garden's autumn need not
 * be the meadow's.
 */
export interface SurfaceSeasonProfile {
  /** Multiplier on the terrain's painted colours. */
  groundMul: [number, number, number];
  /** Colour the bare ground turns toward (straw in winter, gold in autumn) and how far. */
  groundTint: number;
  groundTintMix: number;
  snowCover: number;
  /** Foliage recolour: multiplier and how much of it to apply. */
  foliageMul: [number, number, number];
  foliageMix: number;
  /** 0..1 turn of tree foliage toward ochre, orange and rust. */
  autumnLeaves: number;
  /** 0..1 pale pink blossom speckles in the canopies. */
  blossom: number;
  flowerDensity: number;
  petalTint: number;
  petalMix: number;
  stemTint: number;
  stemMix: number;
}

interface SeasonProfile extends SurfaceSeasonProfile {
  grassRoot: number;
  grassTip: number;
  grassWave: number;
  grassWaveAmount: number;
  grassHeight: number;
  horizonMul: [number, number, number];
  zenithMul: [number, number, number];
  sunColorMul: [number, number, number];
  sunIntensityMul: number;
  cirrusMul: number;
  mountainTint: number;
  mountainMix: number;
  butterflies: number;
  geese: number;
  skyBirds: number;
  /** Scales the grassland's automatic sunshowers. */
  showers: number;
  petalFall: number;
  leafFall: number;
  snowFall: number;
}

const PROFILES: Record<SeasonName, SeasonProfile> = {
  spring: {
    grassRoot: 0x2f6a26, grassTip: 0x94cc5c, grassWave: 0xc6e59a, grassWaveAmount: 0.3, grassHeight: 0.82,
    groundMul: [0.96, 1.08, 0.95], groundTint: 0x5f9a3f, groundTintMix: 0.1, snowCover: 0,
    foliageMul: [1.12, 1.16, 0.98], foliageMix: 0.6, autumnLeaves: 0, blossom: 1,
    flowerDensity: 1, petalTint: 0xfbe6ec, petalMix: 0.3, stemTint: 0x67a641, stemMix: 0.4,
    horizonMul: [1.0, 1.01, 1.0], zenithMul: [1.02, 1.02, 1.0], sunColorMul: [1.0, 1.0, 1.0], sunIntensityMul: 1.0,
    cirrusMul: 0.9, mountainTint: 0x7f9c82, mountainMix: 0.15,
    butterflies: 1, geese: 0, skyBirds: 1, showers: 1, petalFall: 0.35, leafFall: 0, snowFall: 0,
  },
  summer: {
    grassRoot: 0x2f5e24, grassTip: 0xa3c45a, grassWave: 0xefe4a8, grassWaveAmount: 0.42, grassHeight: 1,
    groundMul: [1, 1, 1], groundTint: 0x4f8939, groundTintMix: 0, snowCover: 0,
    foliageMul: [1, 1, 1], foliageMix: 0, autumnLeaves: 0, blossom: 0,
    flowerDensity: 1, petalTint: 0xffffff, petalMix: 0, stemTint: 0x5b8c3a, stemMix: 0,
    horizonMul: [1, 1, 1], zenithMul: [1, 1, 1], sunColorMul: [1, 1, 1], sunIntensityMul: 1,
    cirrusMul: 1, mountainTint: 0x6f8d7b, mountainMix: 0,
    butterflies: 1, geese: 0, skyBirds: 1, showers: 1, petalFall: 0, leafFall: 0, snowFall: 0,
  },
  autumn: {
    grassRoot: 0x5d5a26, grassTip: 0xd8b35a, grassWave: 0xf4d27a, grassWaveAmount: 0.62, grassHeight: 0.95,
    groundMul: [1, 1, 1], groundTint: 0xa08a3c, groundTintMix: 0.72, snowCover: 0,
    foliageMul: [1, 1, 1], foliageMix: 0, autumnLeaves: 0.88, blossom: 0,
    flowerDensity: 0.28, petalTint: 0xc29a5c, petalMix: 0.88, stemTint: 0x8a7a3e, stemMix: 0.6,
    horizonMul: [1.04, 0.99, 0.94], zenithMul: [1.0, 0.98, 0.97], sunColorMul: [1.04, 0.98, 0.9], sunIntensityMul: 0.96,
    cirrusMul: 1.15, mountainTint: 0x8c6c56, mountainMix: 0.28,
    butterflies: 0.12, geese: 1, skyBirds: 0, showers: 0.35, petalFall: 0, leafFall: 0.5, snowFall: 0,
  },
  winter: {
    grassRoot: 0x6b6442, grassTip: 0xd2cbab, grassWave: 0xf1efe6, grassWaveAmount: 0.3, grassHeight: 0.58,
    groundMul: [1, 1, 1], groundTint: 0x857a58, groundTintMix: 0.82, snowCover: 1,
    foliageMul: [0.72, 0.8, 0.82], foliageMix: 0.6, autumnLeaves: 0, blossom: 0,
    flowerDensity: 0, petalTint: 0xffffff, petalMix: 0, stemTint: 0x7a7350, stemMix: 0.6,
    horizonMul: [0.95, 0.98, 1.04], zenithMul: [0.95, 0.98, 1.03], sunColorMul: [0.98, 0.99, 1.03], sunIntensityMul: 0.9,
    cirrusMul: 0.8, mountainTint: 0xc3cddc, mountainMix: 0.4,
    butterflies: 0, geese: 0, skyBirds: 0.4, showers: 0, petalFall: 0, leafFall: 0, snowFall: 0.75,
  },
};

/** The blended season, read by the grassland each frame (numbers) and by shaders through seasonUniforms. */
export interface SeasonLook {
  weights: SeasonWeights;
  dominant: SeasonName;
  horizonMul: THREE.Color;
  zenithMul: THREE.Color;
  sunColorMul: THREE.Color;
  sunIntensityMul: number;
  cirrusMul: number;
  mountainTint: THREE.Color;
  mountainMix: number;
  butterflies: number;
  geese: number;
  skyBirds: number;
  showers: number;
  petalFall: number;
  leafFall: number;
  snowFall: number;
}

/** One uniform set for seasonal surfaces (see seasonalPainted.ts, flowers.ts); fresh objects each call. */
export function createSeasonSurfaceUniforms() {
  return {
    uGrassRoot: { value: new THREE.Color(PROFILES.summer.grassRoot) },
    uGrassTip: { value: new THREE.Color(PROFILES.summer.grassTip) },
    uGrassWave: { value: new THREE.Color(PROFILES.summer.grassWave) },
    uGrassWaveAmount: { value: PROFILES.summer.grassWaveAmount },
    uGrassHeight: { value: 1 },
    uGroundMul: { value: new THREE.Color(1, 1, 1) },
    uGroundTint: { value: new THREE.Color(0x4f8939) },
    uGroundTintMix: { value: 0 },
    /** 1: only green ground takes the season's tint (paths, sand and stone keep their colour); 0: all of it. */
    uGroundGreenOnly: { value: 0 },
    /** Horizontal distance (start, end) over which the terrain's rim keeps its painted colour; far away = no rim. */
    uSeasonRim: { value: new THREE.Vector2(1e5, 1e5 + 1) },
    uSnowCover: { value: 0 },
    uFoliageMul: { value: new THREE.Color(1, 1, 1) },
    uFoliageMix: { value: 0 },
    uAutumnLeaves: { value: 0 },
    uBlossom: { value: 0 },
    uFlowerDensity: { value: 1 },
    uPetalTint: { value: new THREE.Color(1, 1, 1) },
    uPetalMix: { value: 0 },
    uStemTint: { value: new THREE.Color(PROFILES.summer.stemTint) },
    uStemMix: { value: 0 },
  };
}
export type SeasonSurfaceUniforms = ReturnType<typeof createSeasonSurfaceUniforms>;

/** The grassland's set: grass, flowers, terrain, trees and rocks reference these objects directly. */
export const seasonUniforms: SeasonSurfaceUniforms = createSeasonSurfaceUniforms();
// The meadow's outer rim is painted as atmospheric distance.
seasonUniforms.uSeasonRim.value.set(190, 355);

type Table<P> = Record<SeasonName, P>;

function blendNumOf<P>(table: Table<P>, w: SeasonWeights, pick: (p: P) => number): number {
  let v = 0;
  for (const s of SEASONS) v += w[s] * pick(table[s]);
  return v;
}

const tmpColor = new THREE.Color();
function blendHexOf<P>(table: Table<P>, out: THREE.Color, w: SeasonWeights, pick: (p: P) => number): THREE.Color {
  out.setRGB(0, 0, 0);
  for (const s of SEASONS) {
    if (w[s] <= 0) continue;
    tmpColor.setHex(pick(table[s]));
    out.r += tmpColor.r * w[s];
    out.g += tmpColor.g * w[s];
    out.b += tmpColor.b * w[s];
  }
  return out;
}

function blendTripleOf<P>(table: Table<P>, out: THREE.Color, w: SeasonWeights, pick: (p: P) => readonly [number, number, number]): THREE.Color {
  out.setRGB(0, 0, 0);
  for (const s of SEASONS) {
    const [r, g, b] = pick(table[s]);
    out.r += r * w[s];
    out.g += g * w[s];
    out.b += b * w[s];
  }
  return out;
}

const blendNum = (w: SeasonWeights, pick: (p: SeasonProfile) => number) => blendNumOf(PROFILES, w, pick);
const blendHex = (out: THREE.Color, w: SeasonWeights, pick: (p: SeasonProfile) => number) => blendHexOf(PROFILES, out, w, pick);
const blendTriple = (out: THREE.Color, w: SeasonWeights, pick: (p: SeasonProfile) => [number, number, number]) =>
  blendTripleOf(PROFILES, out, w, pick);

/** Blends a surface table by `w` into a uniform set (createSeasonSurfaceUniforms). */
export function writeSurfaceSeason(u: SeasonSurfaceUniforms, table: Table<SurfaceSeasonProfile>, w: SeasonWeights): void {
  blendTripleOf(table, u.uGroundMul.value, w, (p) => p.groundMul);
  blendHexOf(table, u.uGroundTint.value, w, (p) => p.groundTint);
  u.uGroundTintMix.value = blendNumOf(table, w, (p) => p.groundTintMix);
  u.uSnowCover.value = blendNumOf(table, w, (p) => p.snowCover);
  blendTripleOf(table, u.uFoliageMul.value, w, (p) => p.foliageMul);
  u.uFoliageMix.value = blendNumOf(table, w, (p) => p.foliageMix);
  u.uAutumnLeaves.value = blendNumOf(table, w, (p) => p.autumnLeaves);
  u.uBlossom.value = blendNumOf(table, w, (p) => p.blossom);
  u.uFlowerDensity.value = blendNumOf(table, w, (p) => p.flowerDensity);
  blendHexOf(table, u.uPetalTint.value, w, (p) => p.petalTint);
  u.uPetalMix.value = blendNumOf(table, w, (p) => p.petalMix);
  blendHexOf(table, u.uStemTint.value, w, (p) => p.stemTint);
  u.uStemMix.value = blendNumOf(table, w, (p) => p.stemMix);
}

/** A per-season value a world blends for itself: a number, or a linear RGB triple (a colour or a multiplier). */
export type SeasonValue = number | readonly [number, number, number];
export type SeasonLookOf<T extends Record<string, SeasonValue>> = { [K in keyof T]: T[K] extends number ? number : THREE.Color };

/** A linear RGB multiplier, for SeasonValue tables. */
export function rgb(r: number, g: number, b: number): readonly [number, number, number] {
  return [r, g, b];
}

/** Linear RGB triple of an sRGB hex colour, for SeasonValue tables. */
export function hexRGB(hex: number): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

/** Blends a world's own season table by `w` into `out` (numbers stay numbers, triples become THREE.Colors). */
export function blendSeasonTable<T extends Record<string, SeasonValue>>(table: Table<T>, w: SeasonWeights, out?: SeasonLookOf<T>): SeasonLookOf<T> {
  const res = (out ?? {}) as Record<string, number | THREE.Color>;
  for (const key of Object.keys(table.summer)) {
    const sample = table.summer[key];
    if (typeof sample === 'number') {
      res[key] = blendNumOf(table, w, (p) => p[key] as number);
    } else {
      const c = (res[key] as THREE.Color | undefined) ?? new THREE.Color();
      res[key] = blendTripleOf(table, c, w, (p) => p[key] as readonly [number, number, number]);
    }
  }
  return res as SeasonLookOf<T>;
}

function normalise(w: SeasonWeights): SeasonWeights {
  const sum = SEASONS.reduce((a, s) => a + Math.max(0, w[s]), 0);
  if (sum <= 1e-6) return pureSeason('summer');
  return {
    spring: Math.max(0, w.spring) / sum,
    summer: Math.max(0, w.summer) / sum,
    autumn: Math.max(0, w.autumn) / sum,
    winter: Math.max(0, w.winter) / sum,
  };
}

const look: SeasonLook = {
  weights: pureSeason('summer'),
  dominant: 'summer',
  horizonMul: new THREE.Color(1, 1, 1),
  zenithMul: new THREE.Color(1, 1, 1),
  sunColorMul: new THREE.Color(1, 1, 1),
  sunIntensityMul: 1,
  cirrusMul: 1,
  mountainTint: new THREE.Color(PROFILES.summer.mountainTint),
  mountainMix: 0,
  butterflies: 1,
  geese: 0,
  skyBirds: 1,
  showers: 1,
  petalFall: 0,
  leafFall: 0,
  snowFall: 0,
};

/**
 * Places that keep a season of their own. Each follows the calendar or its own pinned season (comfort settings), so
 * the star lake can stay a summer night while the meadow is snowed in. The castle hall is indoors: it has none.
 */
export type SeasonPlace = 'grassland' | 'raingarden' | 'seaside' | 'snowpeak' | 'starlake';
export const SEASON_PLACES: readonly SeasonPlace[] = ['grassland', 'raingarden', 'seaside', 'snowpeak', 'starlake'];

export function isSeasonPlace(v: unknown): v is SeasonPlace {
  return typeof v === 'string' && (SEASON_PLACES as readonly string[]).includes(v);
}

/** Whose season a scene's settings row turns: its own, or the meadow's for the castle hall (which walks there). */
export function seasonPlaceOf(sceneId: string): SeasonPlace | null {
  if (sceneId === 'interior') return 'grassland';
  return isSeasonPlace(sceneId) ? sceneId : null;
}

const placeWeights = {} as Record<SeasonPlace, SeasonWeights>;
const placeVersions = {} as Record<SeasonPlace, number>;
for (const p of SEASON_PLACES) {
  placeWeights[p] = pureSeason('summer');
  placeVersions[p] = 0;
}

/** The grassland's season currently applied (summer until applySeason runs). */
export function currentSeason(): Readonly<SeasonLook> {
  return look;
}

/** Season weights currently applied to a place. */
export function seasonWeightsOf(place: SeasonPlace): Readonly<SeasonWeights> {
  return placeWeights[place];
}

/** Bumped by every applySeason for that place, so a world re-blends its own tables only when its season moved. */
export function seasonVersionOf(place: SeasonPlace): number {
  return placeVersions[place];
}

/**
 * Sets a place's season. For the grassland this also blends its four profiles into the shared uniforms and the
 * frame-read look; a small world blends its own tables on its next refresh (worldSeason).
 */
export function applySeason(weights: SeasonWeights, place: SeasonPlace = 'grassland'): Readonly<SeasonWeights> {
  const w = normalise(weights);
  placeWeights[place] = w;
  placeVersions[place]++;
  if (place === 'grassland') applyGrassland(w);
  return w;
}

function applyGrassland(w: SeasonWeights): void {
  const u = seasonUniforms;
  look.weights = w;
  look.dominant = dominantSeason(w);
  blendHex(u.uGrassRoot.value, w, (p) => p.grassRoot);
  blendHex(u.uGrassTip.value, w, (p) => p.grassTip);
  blendHex(u.uGrassWave.value, w, (p) => p.grassWave);
  u.uGrassWaveAmount.value = blendNum(w, (p) => p.grassWaveAmount);
  u.uGrassHeight.value = blendNum(w, (p) => p.grassHeight);
  writeSurfaceSeason(u, PROFILES, w);

  blendTriple(look.horizonMul, w, (p) => p.horizonMul);
  blendTriple(look.zenithMul, w, (p) => p.zenithMul);
  blendTriple(look.sunColorMul, w, (p) => p.sunColorMul);
  look.sunIntensityMul = blendNum(w, (p) => p.sunIntensityMul);
  look.cirrusMul = blendNum(w, (p) => p.cirrusMul);
  blendHex(look.mountainTint, w, (p) => p.mountainTint);
  look.mountainMix = blendNum(w, (p) => p.mountainMix);
  look.butterflies = blendNum(w, (p) => p.butterflies);
  look.geese = blendNum(w, (p) => p.geese);
  look.skyBirds = blendNum(w, (p) => p.skyBirds);
  look.showers = blendNum(w, (p) => p.showers);
  look.petalFall = blendNum(w, (p) => p.petalFall);
  look.leafFall = blendNum(w, (p) => p.leafFall);
  look.snowFall = blendNum(w, (p) => p.snowFall);
}

/**
 * GLSL shared by every seasonal surface (terrain, grass, flowers, trees, rocks, roofs): the same patchy snow mask everywhere, so a blade
 * shrinks exactly where the ground under it is white. Needs `uniform float uSnowCover` (declared here).
 */
export const SEASON_SNOW_GLSL = /* glsl */ `
uniform float uSnowCover;
float seasonHash( vec2 p ) { return fract( sin( dot( p, vec2( 41.7, 289.3 ) ) ) * 24634.6345 ); }
float seasonNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( seasonHash( i ), seasonHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( seasonHash( i + vec2( 0.0, 1.0 ) ), seasonHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
// 0..1 snow lying at world xz. Full cover leaves soft bare patches (about a tenth of the meadow); thin cover
// keeps only the broad drifts.
float seasonSnowMask( vec2 xz ) {
  if ( uSnowCover <= 0.001 ) return 0.0;
  float n = 0.58 * seasonNoise( xz * 0.045 ) + 0.3 * seasonNoise( xz * 0.17 + 3.7 ) + 0.12 * seasonNoise( xz * 0.83 + 9.1 );
  float th = mix( 1.12, 0.3, uSnowCover );
  return smoothstep( th - 0.07, th + 0.07, n );
}
// Snow albedo (linear), matched to the snowy summit's ground so the two winters read as one.
const vec3 SEASON_SNOW = vec3( 0.47, 0.475, 0.49 );
`;
