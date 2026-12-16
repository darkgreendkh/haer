export const PLAYER = { walkSpeed: 2.8, runSpeed: 7, jumpSpeed: 5, gravity: -18, eyeHeight: 1.6,
  seatedEyeHeight: 1.18, accelTime: 0.24, decelTime: 0.22, lookSmooth: 0.04,
  capsuleRadius: 0.35, capsuleHalfHeight: 0.55, stepHeight: 0.4, maxSlopeDeg: 40,
  mouseSensitivity: 0.002, pitchLimitDeg: 85, fovDeg: 70, fallResetY: -50 };
export const WORLD = { seed: 1213, terrainSize: 1000, terrainSegments: 256, playableRadius: 300, wallRadius: 320, spawnFlatRadius: 15 };
/** fillsPerFrame: grass chunks filled per update after a border crossing (about 1.3 ms each), so no frame hitches. */
export const GRASS = { nearRadius: 50, bladesPerM2: 24, chunkSize: 16, fillsPerFrame: 2 };
export const RENDER = { maxPixelRatio: 2, shadowMapSize: 2048, fogNear: 80, fogFar: 600 };
export const FRAME = { maxDt: 0.1 };
export const FADE_MS = 950;
/**
 * Grassland key/fill lights. The sun comes from the right of the spawn view (+X), high and slightly behind.
 * Through the toon ramp's N.L lookup, roofs and +X faces sit in the top band, spawn-facing (+Z) faces in the
 * middle band (N.L 0.2, clear of the band edges for the 3-band presets) and -X faces in the darkest band.
 * Hemisphere fill is kept low so the bands are not washed out.
 */
export const LIGHTING = {
  sunColor: 0xfff2dc,
  sunIntensity: 4.0,
  /** Direction from the shadow target toward the sun (normalised at use). */
  sunDirection: [0.76, 0.6, 0.2] as [number, number, number],
  sunDistance: 100,
  sunTarget: [0, 0, -30] as [number, number, number],
  hemiSky: 0xdbe8ff,
  hemiGround: 0x6b7a52,
  hemiIntensity: 0.6,
  /** Shadowed direct light keeps 1 - 0.65 = 0.35 of the sun, matching the ramp's darkest band. */
  shadowIntensity: 0.65,
  /** Depth bias (negative = toward lit); about 0.12 m over the 249 m depth range. Stops self-shadow on back faces. */
  shadowBias: -0.0005,
  /** World-space offset along the normal for receivers; about 0.44 of a shadow texel (140 m / 2048). */
  shadowNormalBias: 0.03,
  /** Orthographic shadow frustum: half-width around the target, near, far. */
  shadowHalfExtent: 70,
  shadowNear: 1,
  shadowFar: 250,
};
/** Wildflowers: stem height and head radius ranges in metres (grass is 0.5-0.9 m, so heads clear it). */
export const FLOWERS = { stemMin: 0.75, stemMax: 1.05, headMin: 0.12, headMax: 0.18, patches: 40, perPatchMin: 80, perPatchMax: 150 };

/** Castle: loop route, walking and leg tuning. Values are initial; adjust after visual checks. */
export const CASTLE = {
  seed: 7,
  route: { centerX: 0, centerZ: -100, radiusX: 80, radiusZ: 50, bandHalfWidth: 14, bandBlend: 30, hillKeep: 0.3 },
  walkSpeed: 1.2, accel: 0.4, stopRadius: 30, resumeRadius: 45, resumeDelay: 5,
  kneelTime: 2.5, stairsTime: 2.0,
  hullBottomWalk: 7.0, hullBottomDocked: 2.4,
  thighLength: 5.0, shinLength: 5.0, stride: 3.2, swingFraction: 0.2, swingHeight: 1.2, settleTime: 0.6,
  bodyTiltMaxDeg: 4, bobAmplitude: 0.12, breathAmplitude: 0.05, breathPeriod: 4,
  stairRiseMax: 0.32, stairDepth: 0.4, stairWidth: 2.4,
  /** Hip joints at hull-local (±hipX, 0, ±hipZ); rest footholds at (±restFootX, ground, ±restFootZ). Left = -X, front = -Z. */
  hipX: 5.5, hipZ: 6.5, restFootX: 8, restFootZ: 7.5,
  /** Hull barrel extents (x width, z length, y height above the hull bottom); porch on the bow, floor at y = 0. */
  hullWidth: 14, hullLength: 18, hullHeight: 5, porchWidth: 5, porchDepth: 3,
  /** Window glow: 0xffc27a times this (luminance about 1.05) clears the 0.85 bloom threshold softly. */
  windowGlow: 1.7,
  /** Leg bone radii at the proximal (top) and distal (bottom) joint. */
  thighRadiusTop: 0.46, thighRadiusBottom: 0.36, shinRadiusTop: 0.38, shinRadiusBottom: 0.28,
  maxDrawCalls: 40,
  /** Knee bend hint: hull-local (±1, kneeBendUp, 0), i.e. outward and a little up. */
  kneeBendUp: 0.4,
  /** Chimney steam ring-buffer size (puffs alive at once, all chimneys together). */
  steamPuffs: 60,
  /**
   * Kneeling / rising pause zone: the below-deck collider footprint grown by PLAYER.capsuleRadius plus this skin
   * (metres), front edge clipped at the porch front so the stair landing never pauses the castle.
   */
  kneelSkin: 0.1,
};

/** Crosshair interaction tuning: reach, physics occlusion slack, emissive highlight. */
export const INTERACT = {
  reach: 2.5,
  occlusionSlack: 0.3,
  highlightColor: 0xffe2a8,
  highlightIntensity: 0.25,
};

/** Castle interior shell dimensions, stair limits, and render budget. */
export const INTERIOR = {
  hall: { width: 14, depth: 10, height: 4.5 },
  upperFloorY: 4.8,
  slab: 0.3,
  room: { width: 7, depth: 6, height: 3.6 },
  terraceY: 9.0,
  terrace: { width: 8, depth: 6 },
  railingHeight: 1.1,
  stairWidth: 1.6,
  stairMaxSlopeDeg: 33,
  doorWidth: 1.2,
  headroom: 2.3,
  maxDrawCalls: 220,
  maxTriangles: 600_000,
  doorSwingTime: 0.5,
};

/** Magic door & portal rendering tuning. */
export const PORTAL = {
  doorWidth: 1.32,
  doorHeight: 2.4,
  wallDepth: 0.3,
  openTime: 0.8,
  preloadDelay: 0.8,
  surfaceDepth: 0.3,
  vestibuleDepth: 1.2,
  closeClearance: 0.8,
  maxRenderDistance: 40,
  rtScale: 0.75,
  rtSamples: 4,
};

/** Seaside town world tuning and render budget. */
export const SEASIDE = {
  seed: 2024,
  playableHalfX: 60,
  playableHalfZ: 45,
  maxWalkSlopeDeg: 25,
  waveAmplitude: 0.12,
  gulls: 8,
  maxDrawCalls: 220,
  maxTriangles: 600_000,
};

/** Starlit lake world tuning and render budget. */
export const STARLAKE = {
  seed: 1107, playableHalf: 55, maxWalkSlopeDeg: 25, lakeRadius: 30,
  fireflies: 160, motes: 60, scatterRadius: 2.5, scatterTime: 3,
  ripples: 16, moonIntensity: 0.9, hemiIntensity: 0.35,
  maxDrawCalls: 220, maxTriangles: 600_000,
};

/** Rain garden world tuning and render budget. */
export const RAINGARDEN = {
  seed: 512, playableHalf: 50, maxWalkSlopeDeg: 20,
  rainDrops: 5000, rainBox: 30, rainSpeed: 9, puddles: 12, ripples: 16, splashInterval: 0.35,
  maxDrawCalls: 220, maxTriangles: 600_000,
};

/** Snowy mountain summit world tuning and render budget. */
export const SNOWPEAK = {
  seed: 4810,
  playableHalfX: 55,
  playableHalfZ: 70,
  maxWalkSlopeDeg: 25,
  cloudSeaDepth: 60,
  footprints: 80,
  footprintSpacing: 0.7,
  footprintLife: 40,
  drift: 3200,
  gustTime: 4,
  maxDrawCalls: 220,
  maxTriangles: 600_000,
};

/**
 * Sound. Levels are linear gains; everything changes through ramps, never a jump. Kept quiet on purpose: better that
 * someone turns it up than that it startles them.
 */
export const AUDIO = {
  master: 0.8,
  buses: { ambience: 0.7, sfx: 0.8, music: 0.5, ui: 0.6 },
  /** Seconds for the sound to rise after the first click unlocks audio. */
  unlockFadeIn: 3,
  /** Seconds to fade out when the tab is hidden, and back in when it shows again. */
  hideFade: 2,
  /** Master multiplier while the pause layer is up. */
  pauseDuck: 0.5,
  /** Seconds to settle into a new pause/unpause level. */
  pauseFade: 0.8,
  /** Scene changes behind the paper fade: out with the fade (FADE_MS), in a little slower than the picture. */
  sceneFadeOut: FADE_MS / 1000,
  sceneFadeIn: 1.2,
  /** Crossfade between two worlds when walking through a doorway portal: short, so each space keeps its own sound. */
  portalCrossfade: 0.5,
  /** How far ahead (seconds) scattered one-shots are scheduled on the audio clock. */
  lookahead: 0.2,
  /** Length of the looping noise buffers (long enough that no loop cadence is audible). */
  noiseSeconds: 16,
  /** Warm, fatigue-free master tone shaping: removes sub-bass mud and softens harsh upper-mids/highs. */
  eq: {
    highpassHz: 40,
    presenceHz: 3200,
    presenceGainDb: -2.5,
    presenceQ: 0.9,
    airShelfHz: 8500,
    airShelfGainDb: -3.0,
  },
  /** Seconds to crossfade between acoustic spaces (e.g. hall <-> room, outdoor <-> greenhouse). */
  spaceFade: 0.6,
};
