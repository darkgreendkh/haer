export const PLAYER = { walkSpeed: 4, runSpeed: 7, jumpSpeed: 5, gravity: -18, eyeHeight: 1.6,
  capsuleRadius: 0.35, capsuleHalfHeight: 0.55, stepHeight: 0.4, maxSlopeDeg: 40,
  mouseSensitivity: 0.002, pitchLimitDeg: 85, fovDeg: 70, fallResetY: -50 };
export const WORLD = { seed: 1213, terrainSize: 1000, terrainSegments: 256, playableRadius: 300, wallRadius: 320, spawnFlatRadius: 15 };
export const GRASS = { nearRadius: 50, bladesPerM2: 24, chunkSize: 16 };
export const RENDER = { maxPixelRatio: 2, shadowMapSize: 2048, fogNear: 80, fogFar: 600 };
export const FRAME = { maxDt: 0.1 };
export const FADE_MS = 400;
