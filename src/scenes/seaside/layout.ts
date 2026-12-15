import { PORTAL, SEASIDE } from '../../config';
import { mulberry32 } from '../../core/random';
import type { Box } from '../interior/layout';

export interface SeasideHouse {
  center: [number, number, number];
  size: [number, number, number];
  rotY: number;
  color: number;
  roof: number;
  /** Optional role tag for special architectural details (return door, bakery, shutter house). */
  role?: 'return-door' | 'bakery' | 'shutters' | 'wash-west' | 'wash-east';
}

export interface SeasideLayout {
  heightAt(x: number, z: number): number;
  /** Raw coastal terrain height underneath water/pier (used for heightfield and terrain mesh). */
  landHeightAt(x: number, z: number): number;
  returnDoor: { position: [number, number, number]; rotY: 0 };
  /** Waypoints from the 'magic-door' spawn: down the lane to the plaza, the quay end and the pier tip. */
  paths: Record<'plaza' | 'quay' | 'pier', Array<[number, number, number]>>;
  houses: SeasideHouse[];
  colliders: Box[];
  seaLevel: number;
}

export const SEASIDE_PALETTE = {
  blueHouse: 0x5c8eb2,
  cream: 0xefe3cb,
  ochre: 0xe2b86b,
  salmon: 0xd98a6c,
  seafoam: 0x9fc2b2,
  apricot: 0xead0a8,
  rose: 0xd8a39d,
  limestone: 0xd8cbb6,
  roofTerracotta: 0xb85c3e,
  roofSienna: 0xa64e36,
  roofSlate: 0x5c6d7a,
  roofOchre: 0xc48248,
  stone: 0xb8aa95,
  stoneDark: 0x867b6d,
  cobble: 0xc0b39e,
  wood: 0x7a5436,
  woodDark: 0x523520,
  brass: 0xc99c47,
  grass: 0x729654,
  cliff: 0x8b8071,
  gemTeal: 0x3fa7a0,
};

function clamp01(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Lane & town core height along Z (north +Z high, south -Z low toward sea). Max slope ~17 deg <= 25 deg. */
function townCoreHeight(z: number): number {
  if (z >= 22) return 6.0;
  if (z >= 4) {
    const u = (z - 4) / 18;
    const eased = 0.5 * u + 0.5 * (u * u * (3 - 2 * u));
    return 1.6 + 4.4 * eased;
  }
  if (z >= -4) return 1.6;
  if (z >= -6) {
    const u = (z + 6) / 2;
    return 1.4 + 0.2 * u;
  }
  return 1.4;
}

export function createSeasideLayout(seed: number = SEASIDE.seed): SeasideLayout {
  const rng = mulberry32(seed);
  // Deterministic subtle organic hill variation phase
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;

  const seaLevel = 0.0;
  const UPPER_Y = 6.0;
  const QUAY_Y = 1.4;
  const QUAY_EDGE_Z = -12.0;
  const PIER_HALF_W = 3.0;
  const PIER_TIP_Z = -34.0;
  const RETURN_DOOR_Z = 26.0;

  /** Terrain height used for the heightfield and ground mesh (drops into bay south of quay). */
  const landHeightAt = (x: number, z: number): number => {
    const absX = Math.abs(x);

    // Coastal headlands rising east and west beyond |x| > 26
    const cliffBlend = smoothstep(25.5, 42.0, absX);
    const capeForward = smoothstep(-44.0, -14.0, z); // capes jut out past quay to z ~ -34
    const cliffHeight =
      (7.5 + 8.5 * smoothstep(32, 65, absX) + 1.8 * Math.sin(x * 0.09 + phaseA) * Math.cos(z * 0.08 + phaseB)) *
      capeForward;

    // North hillside behind the upper town (z > 31)
    const northRise = smoothstep(31.0, 58.0, z) * (10.5 + 2.0 * Math.sin(x * 0.11 + phaseB));

    // Town & bay base elevation
    let base: number;
    if (z >= QUAY_EDGE_Z) {
      base = townCoreHeight(z);
    } else {
      // Drop cleanly into harbour seabed south of quay wall
      const drop = smoothstep(QUAY_EDGE_Z, QUAY_EDGE_Z - 3.5, z);
      base = QUAY_Y * (1 - drop) + -3.0 * drop;
    }

    // Blend cliffs over the outer flanks while keeping the central town & harbour bay crisp
    const blended = base * (1 - cliffBlend) + Math.max(base, cliffHeight) * cliffBlend;
    return blended + northRise * (1 - 0.35 * cliffBlend);
  };

  /** Walkable surface height including the stone pier deck extending into the bay. */
  const heightAt = (x: number, z: number): number => {
    if (Math.abs(x) <= PIER_HALF_W && z <= QUAY_EDGE_Z && z >= PIER_TIP_Z) {
      return QUAY_Y;
    }
    if (Math.abs(x) <= 26.0 && z <= -6.0 && z >= QUAY_EDGE_Z) {
      return QUAY_Y;
    }
    return landHeightAt(x, z);
  };

  const returnDoor: SeasideLayout['returnDoor'] = {
    position: [0, UPPER_Y, RETURN_DOOR_Z],
    rotY: 0,
  };

  // ============================================================================
  // 13 COLOURFUL ORIGINAL COASTAL HOUSES (10..14 required)
  // ============================================================================
  const houses: SeasideHouse[] = [
    // North upper terrace (3 houses) — Blue House is centred on the return door at z = 26.0
    {
      center: [0, UPPER_Y, RETURN_DOOR_Z + 3.5],
      size: [8.4, 6.2, 7.0],
      rotY: 0,
      color: SEASIDE_PALETTE.blueHouse,
      roof: SEASIDE_PALETTE.roofSlate,
      role: 'return-door',
    },
    {
      center: [-9.2, UPPER_Y, 25.4],
      size: [6.4, 5.4, 6.2],
      rotY: -0.1,
      color: SEASIDE_PALETTE.ochre,
      roof: SEASIDE_PALETTE.roofTerracotta,
    },
    {
      center: [9.2, UPPER_Y, 25.4],
      size: [6.4, 5.6, 6.0],
      rotY: 0.1,
      color: SEASIDE_PALETTE.cream,
      roof: SEASIDE_PALETTE.roofSienna,
    },

    // West side descending lane & plaza & quay (5 houses)
    {
      center: [-7.6, heightAt(-7.6, 18.0), 18.0],
      size: [6.0, 5.8, 5.8],
      rotY: 0.04,
      color: SEASIDE_PALETTE.salmon,
      roof: SEASIDE_PALETTE.roofTerracotta,
      role: 'wash-west',
    },
    {
      center: [-7.8, heightAt(-7.8, 11.0), 11.0],
      size: [6.2, 5.6, 5.8],
      rotY: -0.04,
      color: SEASIDE_PALETTE.seafoam,
      roof: SEASIDE_PALETTE.roofOchre,
      role: 'shutters',
    },
    {
      center: [-14.8, 1.6, 2.0],
      size: [6.4, 5.2, 7.2],
      rotY: 0,
      color: SEASIDE_PALETTE.cream,
      roof: SEASIDE_PALETTE.roofTerracotta,
      role: 'bakery',
    },
    {
      center: [-16.6, 1.6, -4.4],
      size: [6.0, 5.0, 5.2],
      rotY: 0.12,
      color: SEASIDE_PALETTE.apricot,
      roof: SEASIDE_PALETTE.roofSienna,
    },
    {
      center: [-22.6, 1.6, -3.2],
      size: [5.6, 5.8, 5.4],
      rotY: -0.08,
      color: SEASIDE_PALETTE.rose,
      roof: SEASIDE_PALETTE.roofSlate,
    },

    // East side descending lane & plaza & quay (5 houses)
    {
      center: [7.6, heightAt(7.6, 18.0), 18.0],
      size: [6.0, 5.6, 5.8],
      rotY: -0.04,
      color: SEASIDE_PALETTE.cream,
      roof: SEASIDE_PALETTE.roofOchre,
      role: 'wash-east',
    },
    {
      center: [7.8, heightAt(7.8, 11.0), 11.0],
      size: [6.2, 5.8, 5.8],
      rotY: 0.05,
      color: SEASIDE_PALETTE.ochre,
      roof: SEASIDE_PALETTE.roofTerracotta,
    },
    {
      center: [14.8, 1.6, 2.2],
      size: [6.4, 5.4, 6.8],
      rotY: 0,
      color: SEASIDE_PALETTE.rose,
      roof: SEASIDE_PALETTE.roofSienna,
    },
    {
      center: [16.6, 1.6, -4.2],
      size: [6.0, 5.0, 5.2],
      rotY: -0.12,
      color: SEASIDE_PALETTE.seafoam,
      roof: SEASIDE_PALETTE.roofSlate,
    },
    {
      center: [22.6, 1.6, -3.0],
      size: [5.6, 5.6, 5.4],
      rotY: 0.08,
      color: SEASIDE_PALETTE.limestone,
      roof: SEASIDE_PALETTE.roofTerracotta,
    },
  ];

  // ============================================================================
  // COLLIDERS: decks, houses, 3 m quay/pier guards, cliff boundaries, vestibule
  // ============================================================================
  const colliders: Box[] = [];
  const addBox = (
    x0: number, x1: number,
    y0: number, y1: number,
    z0: number, z1: number,
    guard = false,
  ) => {
    colliders.push({
      center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
      size: [x1 - x0, y1 - y0, z1 - z0],
      ...(guard ? { guard } : {}),
    });
  };

  // Exact flat deck colliders for upper terrace (continuous through doorway vestibule), quay, and stone pier
  addBox(-15, 15, UPPER_Y - 0.6, UPPER_Y, 22.0, RETURN_DOOR_Z + PORTAL.vestibuleDepth + 0.2);
  addBox(-26.5, 26.5, QUAY_Y - 1.2, QUAY_Y, QUAY_EDGE_Z, -5.9); // Quay deck
  addBox(-PIER_HALF_W, PIER_HALF_W, QUAY_Y - 1.5, QUAY_Y, PIER_TIP_Z, QUAY_EDGE_Z + 0.2); // Stone pier deck

  // Return-door vestibule side & back colliders behind z = RETURN_DOOR_Z (depth PORTAL.vestibuleDepth)
  const vHalfW = PORTAL.doorWidth / 2;
  const vZ0 = RETURN_DOOR_Z;
  const vZ1 = RETURN_DOOR_Z + PORTAL.vestibuleDepth;
  const vPad = 0.2;
  addBox(-vHalfW - vPad, -vHalfW, UPPER_Y, UPPER_Y + PORTAL.doorHeight, vZ0, vZ1); // west side
  addBox(vHalfW, vHalfW + vPad, UPPER_Y, UPPER_Y + PORTAL.doorHeight, vZ0, vZ1); // east side
  addBox(-vHalfW - vPad, vHalfW + vPad, UPPER_Y, UPPER_Y + PORTAL.doorHeight, vZ1, vZ1 + vPad); // back wall

  // House colliders (Blue House is split cleanly around the return door & vestibule)
  for (const h of houses) {
    const [cx, cy, cz] = h.center;
    const [sx, sy, sz] = h.size;
    if (h.role === 'return-door') {
      const zFront = cz - sz / 2; // 26.0
      const zBack = cz + sz / 2; // 33.0
      const gapHalf = vHalfW + 0.08;
      // Left wing, right wing, rear block behind vestibule
      addBox(cx - sx / 2, cx - gapHalf, cy - 1, cy + sy, zFront, zBack);
      addBox(cx + gapHalf, cx + sx / 2, cy - 1, cy + sy, zFront, zBack);
      addBox(cx - gapHalf, cx + gapHalf, cy - 1, cy + sy, vZ1 + 0.15, zBack);
    } else {
      colliders.push({
        center: [cx, cy + sy / 2 - 0.5, cz],
        size: [sx, sy + 1.0, sz],
        rotY: h.rotY,
      });
    }
  }

  // Invisible 3 m guard railings along quay edge & pier edges (no player can jump into the sea); guards never
  // occlude interaction.
  const GUARD_TOP = QUAY_Y + 3.0;
  const GUARD_T = 0.4;
  // Quay south edge west & east of pier
  addBox(-26.8, -PIER_HALF_W, QUAY_Y, GUARD_TOP, QUAY_EDGE_Z - GUARD_T, QUAY_EDGE_Z, true);
  addBox(PIER_HALF_W, 26.8, QUAY_Y, GUARD_TOP, QUAY_EDGE_Z - GUARD_T, QUAY_EDGE_Z, true);
  // Pier west, east, and south tip guards
  addBox(-PIER_HALF_W - GUARD_T, -PIER_HALF_W, QUAY_Y, GUARD_TOP, PIER_TIP_Z - GUARD_T, QUAY_EDGE_Z, true);
  addBox(PIER_HALF_W, PIER_HALF_W + GUARD_T, QUAY_Y, GUARD_TOP, PIER_TIP_Z - GUARD_T, QUAY_EDGE_Z, true);
  addBox(-PIER_HALF_W - GUARD_T, PIER_HALF_W + GUARD_T, QUAY_Y, GUARD_TOP, PIER_TIP_Z - GUARD_T, PIER_TIP_Z, true);

  // Invisible side & north cliff containment walls so the player stays inside the town cove
  addBox(-26.8, -25.8, 0, 18, QUAY_EDGE_Z, 30);
  addBox(25.8, 26.8, 0, 18, QUAY_EDGE_Z, 30);
  addBox(-26.5, 26.5, 0, 18, 29.5, 31.0);

  // ============================================================================
  // WALKABLE WAYPOINT PATHS FROM 'magic-door' SPAWN
  // ============================================================================
  const pt = (x: number, z: number): [number, number, number] => [x, heightAt(x, z), z];
  const spawnPt = pt(0, RETURN_DOOR_Z - 1.5); // [0, 6.0, 24.5]

  const paths: SeasideLayout['paths'] = {
    plaza: [spawnPt, pt(0, 15), pt(0, 5), pt(0, 0)],
    quay: [spawnPt, pt(0, 15), pt(0, 0), pt(0, -8.5), pt(20, -8.5)],
    pier: [spawnPt, pt(0, 15), pt(0, 0), pt(0, -12), pt(0, -32)],
  };

  return {
    heightAt,
    landHeightAt,
    returnDoor,
    paths,
    houses,
    colliders,
    seaLevel,
  };
}
