import { PLAYER } from '../config';
import { SEASON_PLACES, isSeasonName, type SeasonPlace, type SeasonPreference } from './season';

const SETTINGS_KEY = 'haer:comfort:v1';
const MEMORY_KEY = 'haer:memory:v1';

export interface ComfortSettings {
  /** Camera vertical FOV in degrees (60..90). */
  fovDeg: number;
  /** Multiplier on PLAYER.mouseSensitivity (0.5..1.8). */
  mouseSensitivityScale: number;
  /** Strolling walk speed in m/s (2.0..4.0). */
  walkSpeed: number;
  /** Disables opening camera glide, light shafts, and calms foliage waves. */
  reducedMotion: boolean;
  /** Shows quiet descriptive inscriptions while seated at viewpoints (H5). */
  showInscriptions: boolean;
  /** L6: each place's season: 'auto' follows the real calendar, a season name keeps that place in it. */
  seasons: Record<SeasonPlace, SeasonPreference>;
}

function allSeasons(pref: SeasonPreference): Record<SeasonPlace, SeasonPreference> {
  const out = {} as Record<SeasonPlace, SeasonPreference>;
  for (const p of SEASON_PLACES) out[p] = pref;
  return out;
}

export const DEFAULT_COMFORT: ComfortSettings = {
  fovDeg: PLAYER.fovDeg,
  mouseSensitivityScale: 1,
  walkSpeed: PLAYER.walkSpeed,
  reducedMotion: false,
  showInscriptions: true,
  seasons: allSeasons('auto'),
};

/** Live mutable comfort settings read by movement & camera without plumbing through every helper. */
export const activeComfort: ComfortSettings = { ...DEFAULT_COMFORT };

/** Shared uniform read by grass/foliage shaders to calm waves when reducedMotion is enabled. */
export const comfortUniforms = {
  uMotionScale: { value: 1 },
};

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
}

/** Earlier saves kept one season for every place; it carries over to all of them. */
type StoredComfort = Partial<ComfortSettings> & { season?: unknown };

function sanitizeSeasons(raw: StoredComfort | null | undefined): Record<SeasonPlace, SeasonPreference> {
  const out = allSeasons(isSeasonName(raw?.season) ? raw.season : 'auto');
  const stored = raw?.seasons as Partial<Record<string, unknown>> | undefined;
  if (stored && typeof stored === 'object') {
    for (const p of SEASON_PLACES) {
      const v = stored[p];
      if (v === 'auto' || isSeasonName(v)) out[p] = v;
    }
  }
  return out;
}

export function sanitizeComfort(raw: StoredComfort | null | undefined): ComfortSettings {
  return {
    fovDeg: clamp(raw?.fovDeg ?? DEFAULT_COMFORT.fovDeg, 60, 90),
    mouseSensitivityScale: clamp(raw?.mouseSensitivityScale ?? DEFAULT_COMFORT.mouseSensitivityScale, 0.5, 1.8),
    walkSpeed: clamp(raw?.walkSpeed ?? DEFAULT_COMFORT.walkSpeed, 2.0, 4.0),
    reducedMotion: Boolean(raw?.reducedMotion ?? DEFAULT_COMFORT.reducedMotion),
    showInscriptions: raw?.showInscriptions === undefined ? DEFAULT_COMFORT.showInscriptions : Boolean(raw.showInscriptions),
    seasons: sanitizeSeasons(raw),
  };
}

export function applyComfortSettings(next: Partial<ComfortSettings>): ComfortSettings {
  const clean = sanitizeComfort({ ...activeComfort, ...next });
  Object.assign(activeComfort, clean);
  comfortUniforms.uMotionScale.value = clean.reducedMotion ? 0.3 : 1;
  return clean;
}

function getStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadComfortSettings(storage: Storage | null = getStorage()): ComfortSettings {
  if (!storage) return applyComfortSettings(DEFAULT_COMFORT);
  try {
    const text = storage.getItem(SETTINGS_KEY);
    if (!text) return applyComfortSettings(DEFAULT_COMFORT);
    return applyComfortSettings(JSON.parse(text) as Partial<ComfortSettings>);
  } catch {
    return applyComfortSettings(DEFAULT_COMFORT);
  }
}

export function saveComfortSettings(settings: ComfortSettings, storage: Storage | null = getStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(sanitizeComfort(settings)));
  } catch {
    /* ignore quota or private-mode errors */
  }
}

// ============================================================================
// M2: Quiet traces left in the world (no save UI, no counters, just gentle memory)
// ============================================================================

export interface WorldMemory {
  visited: boolean;
  visitedWorlds: string[];
  starlakeLanterns: boolean[];
  raingardenLamps: boolean;
  snowpeakLantern: boolean;
  snowpeakCairn: number;
  snowpeakSnowman: number;
  /** H3: persistent small glowing lights placed by the player per scene. */
  keptLights: Record<string, Array<[number, number, number]>>;
  /** M5: epoch ms when the player planted a flower seed in the rain garden greenhouse. */
  greenhouseFlowerPlantedAt: number | null;
  /** M2: the grassland's time of day (phase in [0, 1)) when last seen, so the light picks up where it was. */
  grasslandDayPhase: number | null;
  /** M2: the world the player was last in, for a quiet line under "欢迎回来". */
  lastWorld: string | null;
}

export function emptyWorldMemory(): WorldMemory {
  return {
    visited: false,
    visitedWorlds: [],
    starlakeLanterns: [false, false, false, false],
    raingardenLamps: false,
    snowpeakLantern: false,
    snowpeakCairn: 0,
    snowpeakSnowman: 0,
    keptLights: {},
    greenhouseFlowerPlantedAt: null,
    grasslandDayPhase: null,
    lastWorld: null,
  };
}

export function loadWorldMemory(storage: Storage | null = getStorage()): WorldMemory {
  const base = emptyWorldMemory();
  if (!storage) return base;
  try {
    const raw = storage.getItem(MEMORY_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<WorldMemory>;
    const keptLights: Record<string, Array<[number, number, number]>> = {};
    if (parsed.keptLights && typeof parsed.keptLights === 'object') {
      for (const [k, list] of Object.entries(parsed.keptLights)) {
        if (Array.isArray(list)) {
          keptLights[k] = list
            .filter((p): p is [number, number, number] => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))
            .slice(0, 8);
        }
      }
    }
    return {
      visited: Boolean(parsed.visited),
      visitedWorlds: Array.isArray(parsed.visitedWorlds)
        ? parsed.visitedWorlds.filter((v): v is string => typeof v === 'string')
        : [],
      starlakeLanterns: Array.isArray(parsed.starlakeLanterns) && parsed.starlakeLanterns.length === 4
        ? parsed.starlakeLanterns.map(Boolean)
        : base.starlakeLanterns,
      raingardenLamps: Boolean(parsed.raingardenLamps),
      snowpeakLantern: Boolean(parsed.snowpeakLantern),
      snowpeakCairn: clamp(Math.floor(parsed.snowpeakCairn ?? 0), 0, 5),
      snowpeakSnowman: clamp(Math.floor(parsed.snowpeakSnowman ?? 0), 0, 3),
      keptLights,
      greenhouseFlowerPlantedAt:
        typeof parsed.greenhouseFlowerPlantedAt === 'number' && Number.isFinite(parsed.greenhouseFlowerPlantedAt)
          ? parsed.greenhouseFlowerPlantedAt
          : null,
      grasslandDayPhase:
        typeof parsed.grasslandDayPhase === 'number' && Number.isFinite(parsed.grasslandDayPhase)
          ? ((parsed.grasslandDayPhase % 1) + 1) % 1
          : null,
      lastWorld: typeof parsed.lastWorld === 'string' ? parsed.lastWorld : null,
    };
  } catch {
    return base;
  }
}

export function patchWorldMemory(patch: Partial<WorldMemory>, storage: Storage | null = getStorage()): WorldMemory {
  const next: WorldMemory = { ...loadWorldMemory(storage), ...patch };
  if (storage) {
    try {
      storage.setItem(MEMORY_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return next;
}
