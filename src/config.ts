export const PLAYER = { walkSpeed: 4, runSpeed: 7, jumpSpeed: 5, gravity: -18, eyeHeight: 1.6,
  capsuleRadius: 0.35, capsuleHalfHeight: 0.55, stepHeight: 0.4, maxSlopeDeg: 40,
  mouseSensitivity: 0.002, pitchLimitDeg: 85, fovDeg: 70, fallResetY: -50 };
export const WORLD = { seed: 1213, terrainSize: 1000, terrainSegments: 256, playableRadius: 300, wallRadius: 320, spawnFlatRadius: 15 };
export const GRASS = { nearRadius: 50, bladesPerM2: 24, chunkSize: 16 };
export const RENDER = { maxPixelRatio: 2, shadowMapSize: 2048, fogNear: 80, fogFar: 600 };
export const FRAME = { maxDt: 0.1 };
export const FADE_MS = 400;
/**
 * Grassland key/fill lights. The sun comes from the right of the spawn view (+X), high and slightly behind,
 * so castle roofs and +X faces sit in the top toon band, spawn-facing (+Z) faces in the middle band, and
 * -X faces in the darkest band. Hemisphere fill is kept low so the bands are not washed out.
 */
export const LIGHTING = {
  sunColor: 0xfff2dc,
  sunIntensity: 4.0,
  /** Direction from the shadow target toward the sun (normalised at use). */
  sunDirection: [0.78, 0.6, 0.15] as [number, number, number],
  sunDistance: 100,
  hemiSky: 0xdbe8ff,
  hemiGround: 0x6b7a52,
  hemiIntensity: 0.6,
  /** Shadowed direct light keeps 1 - 0.65 = 0.35 of the sun, matching the ramp's darkest band. */
  shadowIntensity: 0.65,
  /** World-space offset along the normal; removes acne on lit faces (painted materials cast from front faces). */
  shadowNormalBias: 0.05,
};
