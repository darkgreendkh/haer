import * as THREE from 'three';
import { PORTAL, SNOWPEAK } from '../../config';
import { mulberry32 } from '../../core/random';
import type { Box } from '../interior/layout';
import type { Anchor, Waypoint, WorldLayout } from '../world/types';

/** Thin pale-blue high-altitude fog: clear across the playable ridge, softening distant peaks toward the horizon. */
export const FOG_NEAR = 220;
export const FOG_FAR = 1200;

export interface RockOutcrop {
  x: number;
  z: number;
  radius: number;
  height: number;
  rotY: number;
}

export interface SnowpeakLayout extends WorldLayout {
  hut: { center: [number, number, number]; size: [number, number, number]; deck: THREE.Box3 };   // return door in its south wall
  summit: [number, number, number];        // the bell frame
  cloudSeaY: number;                        // summit ground - SNOWPEAK.cloudSeaDepth
  railings: Array<[[number, number], [number, number]]>;   // invisible 3 m cliff-edge fences, as segments
  isSnow(x: number, z: number): boolean;    // false on the hut deck and bare rocks
  paths: Record<'summit' | 'cairn' | 'ledge' | 'sled', Waypoint[]>;
  /** Raw mountain terrain height underneath the wooden hut deck (used for heightfield and terrain mesh). */
  landHeightAt(x: number, z: number): number;
  /** Bare granite/slate outcrops breaking through the snow along the ridge flanks. */
  rocks: readonly RockOutcrop[];
  /** Timber pole standing east-south-east of the hut, anchoring the hut's prayer-flag string. */
  hutFlagPole: [number, number, number];
  /** Prayer-flag lines: [start, end] in world coordinates (hut to pole + four strings off the summit bell frame). */
  flagLines: Array<[THREE.Vector3, THREE.Vector3]>;
  /** Fixed downhill sled run beside the hut (about 8 m from top to bottom). */
  sledRun: { from: [number, number]; to: [number, number] };
  /** Cairn spot beside the mid-ridge trail. */
  cairnSpot: [number, number];
}

const DOOR_Z = 48.0;
const HUT_HALF_W = 3.8;
const HUT_DEPTH = 5.6;
const HUT_WALL_H = 3.2;
const DECK_HALF_W = 4.2;
const DECK_Z0 = 43.6;
const SUMMIT_Z = -46.0;
const SUMMIT_RISE = 18.0;
const RAILING_SEGMENTS = 44;
const RIM_TABLE = 4096;
const RAIL_H = 3.2;
const RAIL_T = 0.45;

function clamp01(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

function smoothstep(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function createSnowpeakLayout(seed: number = SNOWPEAK.seed): SnowpeakLayout {
  const rng = mulberry32(seed);
  const pRim1 = rng() * Math.PI * 2;
  const pRim2 = rng() * Math.PI * 2;
  const pSnow1 = rng() * Math.PI * 2;
  const pSnow2 = rng() * Math.PI * 2;

  const hutZ0 = DOOR_Z - PORTAL.wallDepth; // 47.7 (south wall outer face)
  const hutZ1 = hutZ0 + HUT_DEPTH;        // 53.3 (north wall outer face)

  /**
   * Closed polar rim of the walkable ridge around the origin (azimuth a = atan2(z, x)):
   * broad around the northern hut & sled basin (+Z), narrowing to a dramatic summit crest & southern overlook (-Z),
   * with a western overlook bulge around z ~ -16.
   */
  const rimRadiusExact = (a: number): number => {
    const northness = Math.sin(a);
    // West ledge bulge is around a ~ -2.52 rad (third quadrant: x < 0, z < 0).
    let dLedge = a - (-2.52);
    while (dLedge > Math.PI) dLedge -= Math.PI * 2;
    while (dLedge < -Math.PI) dLedge += Math.PI * 2;
    const ledgeBulge = 4.8 * Math.exp(-(dLedge * dLedge) / 0.14);
    const rx =
      20.5 +
      4.5 * northness +
      ledgeBulge +
      0.8 * Math.sin(3 * a + pRim1) +
      0.5 * Math.cos(5 * a + pRim2);
    const rz = 55.4;
    const ca = Math.cos(a) / rx;
    const sa = Math.sin(a) / rz;
    return 1 / Math.sqrt(ca * ca + sa * sa);
  };
  // The terrain evaluates the rim about 29k times per build: a table of RIM_TABLE steps around the circle with linear
  // interpolation (error well under a millimetre) replaces the exp and four trig calls. Everything (height, railings,
  // isSnow) reads the same table, so they agree exactly.
  const rimTable = new Float64Array(RIM_TABLE + 1);
  for (let i = 0; i <= RIM_TABLE; i++) rimTable[i] = rimRadiusExact(-Math.PI + (i / RIM_TABLE) * Math.PI * 2);
  const rimRadiusAt = (a: number): number => {
    // Any angle (the railings walk 0..2 PI): wrap into one turn starting at -PI.
    let u = (a + Math.PI) / (Math.PI * 2);
    u -= Math.floor(u);
    const t = u * RIM_TABLE;
    const i = Math.min(RIM_TABLE - 1, Math.floor(t));
    const f = t - i;
    return rimTable[i] + (rimTable[i + 1] - rimTable[i]) * f;
  };

  /** Ridge centerline climb: flat apron (y = 0) at z >= 42, rising 18 m to the summit at z = -46, dipping slightly to the south overlook. */
  const spineHeight = (z: number): number => {
    if (z >= 42) return 0;
    if (z >= SUMMIT_Z) {
      const u = (42 - z) / (42 - SUMMIT_Z); // 0 at z = 42, 1 at z = -46 (88 m span)
      return SUMMIT_RISE * (u * u * (3 - 2 * u));
    }
    // Gently rounded south overlook beyond the summit bell frame (z = -46 .. -56).
    const s = smoothstep(SUMMIT_Z, -57, z);
    return SUMMIT_RISE - 1.35 * s;
  };

  /** Gentle sledding knoll on the east meadow near the hut: top around (13.5, 33.5), sliding north-east to (16.5, 41.0). */
  const sledKnoll = (x: number, z: number): number => {
    const dx = (x - 13.0) / 10.5;
    const dz = (z - 31.5) / 11.0;
    const r2 = dx * dx + dz * dz;
    if (r2 >= 1) return 0;
    const w = 1 - r2;
    return 1.85 * w * w;
  };

  const pad = { x0: -6.2, x1: 6.2, z0: 42.6, z1: 54.0 };
  const PAD_BLEND = 3.2;

  const landHeightAt = (x: number, z: number): number => {
    const r = Math.sqrt(x * x + z * z);
    const a = Math.atan2(z, x);
    const rimR = rimRadiusAt(a);

    // Base ridge height: spine climb minus an alpine lateral crown drop (opening valley views to the cloud sea on
    // both flanks while keeping lateral slope <= ~17 deg) and subtle wind-sculpted snow swells.
    const lateralFrac = clamp01(Math.abs(x) / 24);
    const crownDrop = 4.9 * lateralFrac * lateralFrac * (3 - 2 * lateralFrac);
    const swell =
      0.34 * Math.sin(x / 12.5 + pSnow1) * Math.cos(z / 14.0 + pSnow2) +
      0.20 * Math.sin((x - z) / 9.0 + pSnow2);

    // Keep the hut apron and summit crown level.
    const hutDx = Math.max(pad.x0 - x, x - pad.x1, 0);
    const hutDz = Math.max(pad.z0 - z, z - pad.z1, 0);
    const hutMask = smoothstep(0, PAD_BLEND, Math.sqrt(hutDx * hutDx + hutDz * hutDz));
    const summitMask = smoothstep(1.8, 6.5, Math.sqrt(x * x + (z - SUMMIT_Z) * (z - SUMMIT_Z)));

    // Lateral crown shapes outer flanks away from the level hut pad and summit pad.
    let y = spineHeight(z) - crownDrop * hutMask * summitMask + swell * hutMask * summitMask + sledKnoll(x, z) * hutMask;

    // Under the hut & behind the deck front sill (z > 44.1), dip the raw snow by 0.16 m so the timber deck stands proud.
    const underDeckX = 1 - smoothstep(DECK_HALF_W - 0.5, DECK_HALF_W + 0.6, Math.abs(x));
    const underDeckZ = smoothstep(DECK_Z0 + 0.4, DECK_Z0 + 1.4, z) * (1 - smoothstep(hutZ1, hutZ1 + 1.2, z));
    y -= 0.16 * underDeckX * underDeckZ;

    // Beyond the shoulder buffer (2.4 m outside the railing line), plunge steeply into the sea of clouds (y ~ -64).
    const cliffStart = rimR + 2.0;
    if (r > cliffStart) {
      const over = r - cliffStart;
      const crag = 1 + 0.08 * Math.sin(11 * a + pRim1) * Math.cos(over * 0.25);
      y -= 80 * smoothstep(0, 23, over) * crag;
    }
    return y;
  };

  const vestZ1 = DOOR_Z + PORTAL.vestibuleDepth + 0.2;
  const onDeckOrVestibule = (x: number, z: number): boolean =>
    Math.abs(x) <= DECK_HALF_W && z >= DECK_Z0 && z <= vestZ1;

  const heightAt = (x: number, z: number): number => (onDeckOrVestibule(x, z) ? 0 : landHeightAt(x, z));

  const deck = new THREE.Box3(
    new THREE.Vector3(-DECK_HALF_W, -0.22, DECK_Z0),
    new THREE.Vector3(DECK_HALF_W, 0, hutZ0),
  );
  const hut: SnowpeakLayout['hut'] = {
    center: [0, HUT_WALL_H / 2, (hutZ0 + hutZ1) / 2],
    size: [HUT_HALF_W * 2, HUT_WALL_H, HUT_DEPTH],
    deck,
  };
  const returnDoor: Anchor = { position: [0, 0, DOOR_Z], rotY: 0 };

  const summitY = heightAt(0, SUMMIT_Z);
  const summit: [number, number, number] = [0, summitY, SUMMIT_Z];
  const cloudSeaY = summitY - SNOWPEAK.cloudSeaDepth;

  // Bare alpine rock outcrops along the ridge shoulders (clear of every trail and open-snow meadow).
  const rockPlacements: Array<[number, number, number, number]> = [
    [-12.5, 37.5, 1.8, 1.2],
    [16.2, 22.0, 2.0, 1.4],
    [-14.8, 12.0, 1.9, 1.3],
    [13.2, -4.0, 1.9, 1.3],
    [-13.5, -26.0, 1.8, 1.2],
    [11.0, -28.0, 1.7, 1.1],
    [-8.8, -43.0, 1.6, 1.0],
    [8.8, -44.0, 1.6, 1.0],
  ];
  const rocks: RockOutcrop[] = rockPlacements.map(([x, z, radius, height]) => ({
    x,
    z,
    radius,
    height,
    rotY: rng() * Math.PI * 2,
  }));

  const isSnow = (x: number, z: number): boolean => {
    if (x >= deck.min.x && x <= deck.max.x && z >= deck.min.z && z <= deck.max.z) return false;
    if (Math.abs(x) <= HUT_HALF_W + 0.15 && z >= hutZ0 - 0.05 && z <= hutZ1 + 0.15) return false;
    for (const r of rocks) {
      const dx = x - r.x;
      const dz = z - r.z;
      if (dx * dx + dz * dz <= r.radius * r.radius) return false;
    }
    const rad = Math.hypot(x, z);
    if (rad > rimRadiusAt(Math.atan2(z, x)) + 2.2) return false;
    return true;
  };

  // ==========================================================================
  // Cliff-edge railings (closed loop of invisible 3 m guard segments)
  // ==========================================================================
  const rimPoint = (idx: number): [number, number] => {
    const a = ((idx % RAILING_SEGMENTS) / RAILING_SEGMENTS) * Math.PI * 2;
    const r = rimRadiusAt(a) - 0.4;
    return [r * Math.cos(a), r * Math.sin(a)];
  };
  const railings: SnowpeakLayout['railings'] = [];
  for (let i = 0; i < RAILING_SEGMENTS; i++) {
    railings.push([rimPoint(i), rimPoint(i + 1)]);
  }

  // ==========================================================================
  // Colliders
  // ==========================================================================
  const colliders: Box[] = [];
  const addBox = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, guard = false): void => {
    colliders.push({
      center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
      size: [x1 - x0, y1 - y0, z1 - z0],
      ...(guard ? { guard } : {}),
    });
  };

  // Wooden deck floor slab (continuous across the threshold and vestibule).
  addBox(-DECK_HALF_W, DECK_HALF_W, -0.35, 0, DECK_Z0, vestZ1);

  // Stone hut split around the return doorway and its vestibule (PORTAL.vestibuleDepth behind DOOR_Z).
  const vHalfW = PORTAL.doorWidth / 2;
  const gapHalf = vHalfW + 0.08;
  const vZ1 = DOOR_Z + PORTAL.vestibuleDepth;
  const hutTop = HUT_WALL_H + 2.2;
  addBox(-HUT_HALF_W, -gapHalf, -1, hutTop, hutZ0, hutZ1);
  addBox(gapHalf, HUT_HALF_W, -1, hutTop, hutZ0, hutZ1);
  addBox(-gapHalf, gapHalf, -1, hutTop, vZ1 + 0.15, hutZ1);
  addBox(-vHalfW - 0.2, -vHalfW, 0, PORTAL.doorHeight, DOOR_Z, vZ1);
  addBox(vHalfW, vHalfW + 0.2, 0, PORTAL.doorHeight, DOOR_Z, vZ1);
  addBox(-vHalfW - 0.2, vHalfW + 0.2, 0, PORTAL.doorHeight, vZ1, vZ1 + 0.2);

  // Invisible cliff-edge guard railings (overlapping at vertices so corners have no gap).
  for (const [p, q] of railings) {
    const dx = q[0] - p[0];
    const dz = q[1] - p[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    const ya = landHeightAt(p[0], p[1]);
    const yb = landHeightAt(q[0], q[1]);
    const y0 = Math.min(ya, yb) - 1.5;
    const y1 = Math.max(ya, yb) + RAIL_H;
    colliders.push({
      center: [(p[0] + q[0]) / 2, (y0 + y1) / 2, (p[1] + q[1]) / 2],
      size: [len + 0.4, y1 - y0, RAIL_T],
      rotY: Math.atan2(-dz, dx),
      guard: true,
    });
  }

  // Rock outcrop colliders.
  for (const r of rocks) {
    const gy = landHeightAt(r.x, r.z);
    colliders.push({
      center: [r.x, gy + r.height * 0.45, r.z],
      size: [r.radius * 1.35, r.height * 1.4, r.radius * 1.35],
      rotY: r.rotY,
    });
  }

  // Hut prayer-flag pole (placed south-east of the deck so the fluttering flags frame the spawn view) & summit posts.
  const poleX = 5.6;
  const poleZ = 36.2;
  const poleY = landHeightAt(poleX, poleZ);
  const hutFlagPole: [number, number, number] = [poleX, poleY, poleZ];
  colliders.push({ center: [poleX, poleY + 1.6, poleZ], size: [0.24, 3.4, 0.24] });

  for (const s of [-1, 1]) {
    const px = s * 1.15;
    const py = heightAt(px, SUMMIT_Z);
    colliders.push({ center: [px, py + 1.5, SUMMIT_Z], size: [0.28, 3.0, 0.28] });
  }
  const tieOffsets: Array<[number, number]> = [
    [-4.2, -3.8],
    [4.2, -3.8],
    [-4.2, 3.8],
    [4.2, 3.8],
  ];
  for (const [ox, oz] of tieOffsets) {
    const tx = summit[0] + ox;
    const tz = summit[2] + oz;
    const ty = heightAt(tx, tz);
    colliders.push({ center: [tx, ty + 0.9, tz], size: [0.22, 1.9, 0.22] });
  }

  // Prayer-flag string endpoints: two strings from the hut eaves to the timber pole, four from the summit bell frame.
  const flagLines: Array<[THREE.Vector3, THREE.Vector3]> = [
    [
      new THREE.Vector3(HUT_HALF_W - 0.1, HUT_WALL_H - 0.15, hutZ0 + 0.3),
      new THREE.Vector3(poleX, poleY + 2.95, poleZ),
    ],
    [
      new THREE.Vector3(HUT_HALF_W - 0.1, HUT_WALL_H + 0.25, hutZ0 + 2.6),
      new THREE.Vector3(poleX, poleY + 2.55, poleZ),
    ],
    ...tieOffsets.map(([ox, oz]): [THREE.Vector3, THREE.Vector3] => {
      const tx = summit[0] + ox;
      const tz = summit[2] + oz;
      const ty = heightAt(tx, tz);
      return [
        new THREE.Vector3(summit[0] + Math.sign(ox) * 1.15, summitY + 2.75, summit[2]),
        new THREE.Vector3(tx, ty + 1.65, tz),
      ];
    }),
  ];

  const sledRun: SnowpeakLayout['sledRun'] = {
    from: [12.6, 33.5],
    to: [15.2, 41.2],
  };
  const cairnSpot: [number, number] = [-5.5, 4.0];

  // ==========================================================================
  // Walkable waypoint paths from the 'magic-door' spawn
  // ==========================================================================
  const pt = (x: number, z: number): Waypoint => [x, heightAt(x, z), z];
  const spawn = pt(0, DOOR_Z - 1.5);
  const paths: SnowpeakLayout['paths'] = {
    summit: [spawn, pt(0, 34), pt(1.5, 16), pt(-1.5, -4), pt(1.0, -24), pt(0, SUMMIT_Z + 2.4)],
    cairn: [spawn, pt(0, 34), pt(-2.0, 18), pt(cairnSpot[0], cairnSpot[1] + 1.8)],
    ledge: [spawn, pt(0, 34), pt(-4.0, 14), pt(-10.5, -4), pt(-18.2, -16)],
    sled: [spawn, pt(3.8, 42), pt(11.4, 34.8)],
  };

  return {
    heightAt,
    landHeightAt,
    returnDoor,
    paths,
    colliders,
    hut,
    summit,
    cloudSeaY,
    railings,
    isSnow,
    rocks,
    hutFlagPole,
    flagLines,
    sledRun,
    cairnSpot,
  };
}
