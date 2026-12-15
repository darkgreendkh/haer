import { PORTAL, STARLAKE } from '../../config';
import { mulberry32 } from '../../core/random';
import type { Box } from '../interior/layout';
import type { Anchor, Waypoint, WorldLayout } from '../world/types';

/** Linear night fog (three's smoothstep fog), shared by the scene fog and the lake's treeline reflection. */
export const FOG_NEAR = 70;
export const FOG_FAR = 420;

export interface StarlakeLayout extends WorldLayout {
  waterY: number;
  shoreRadiusAt(angle: number): number;          // irregular shore, STARLAKE.lakeRadius ± 3
  jetty: { from: [number, number]; to: [number, number]; width: number; deckY: number };
  meadow: { center: [number, number]; radius: number };   // where the fireflies live
  treeline: { radius: number; base: number; terms: Array<[amp: number, freq: number, phase: number]> };
  treelineHeight(azimuth: number): number;       // base + Σ amp·sin(freq·az + phase)
  paths: Record<'jetty' | 'east-shore' | 'west-shore' | 'meadow', Waypoint[]>;
  /** Terrain alone (no jetty deck): the height mesh and heightfield follow it. */
  landHeightAt(x: number, z: number): number;
  /** Boathouse footprint on the north shore; its south wall face is at z0 (PORTAL.wallDepth in front of the door). */
  boathouse: { x0: number; x1: number; z0: number; z1: number; floorY: number; wallHeight: number };
}

/** Angles are azimuths atan2(z, x): 0 = east (+X), PI/2 = north (+Z). */
const NORTH = Math.PI / 2;

/** Ground at the waterline, metres above the water. */
const BANK = 0.3;
/** Gentle rise across the walkable ring of grass and sand (over BELT metres from the shore). */
const BELT_RISE = 1.0;
const BELT = 16;
/** The wooded hillside: HILL metres up between HILL_START and HILL_END from the shore (about 50 degrees at its steepest). */
const HILL = 9;
const HILL_START = 17;
const HILL_END = 28;
/** Fence: centre line FENCE_OFFSET outside the shoreline, thickness, height above the ground. */
const FENCE_OFFSET = 0.6;
const FENCE_T = 0.4;
const FENCE_H = 3;
const FENCE_STEP_DEG = 3;
/** Jetty rails: thickness and height above the deck. */
const RAIL_T = 0.4;
const RAIL_H = 3;
const JETTY_X = 7;
const JETTY_WIDTH = 2.4;
/** The deck starts this far inland of the shoreline and reaches this far past it. */
const JETTY_INLAND = 2.5;
const JETTY_REACH = 14;
/** The return door stands this far inland of the north shore. */
const DOOR_INLAND = 7;
const BOATHOUSE_HALF_W = 4;
const BOATHOUSE_DEPTH = 6;
const BOATHOUSE_WALL_H = 3.2;

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function createStarlakeLayout(seed: number = STARLAKE.seed): StarlakeLayout {
  const rng = mulberry32(seed);
  const waterY = 0;

  // Shoreline: four integer-frequency sines (seamless around the lake) whose amplitudes sum to exactly 3 m.
  const shoreTerms: Array<[number, number, number]> = [
    [1.3, 2, rng() * Math.PI * 2],
    [0.9, 3, rng() * Math.PI * 2],
    [0.5, 5, rng() * Math.PI * 2],
    [0.3, 7, rng() * Math.PI * 2],
  ];
  const [s0, s1, s2, s3] = shoreTerms;
  // Unrolled: every terrain node evaluates this a few times.
  const shoreRadiusAt = (a: number): number =>
    STARLAKE.lakeRadius +
    s0[0] * Math.sin(s0[1] * a + s0[2]) +
    s1[0] * Math.sin(s1[1] * a + s1[2]) +
    s2[0] * Math.sin(s2[1] * a + s2[2]) +
    s3[0] * Math.sin(s3[1] * a + s3[2]);

  // Distant treeline ring: integer frequencies, so the silhouette closes on itself.
  const treeline: StarlakeLayout['treeline'] = {
    radius: 110,
    base: 28,
    terms: (
      [
        [4.0, 3],
        [2.6, 7],
        [1.6, 17],
        [1.1, 41],
        [1.3, 89],
        [0.9, 151],
      ] as Array<[number, number]>
    ).map(([amp, freq]) => [amp, freq, rng() * Math.PI * 2] as [number, number, number]),
  };
  const treelineHeight = (az: number): number => {
    let h = treeline.base;
    for (const [amp, freq, phase] of treeline.terms) h += amp * Math.sin(freq * az + phase);
    return h;
  };

  // Rolling hilltops beyond the steep slope: two crossed sine pairs (cheap; most terrain nodes are out here).
  const px = rng() * Math.PI * 2;
  const pz = rng() * Math.PI * 2;
  const plateauRoll = (x: number, z: number): number =>
    0.6 * Math.sin(x / 23 + px) * Math.cos(z / 19 + pz) + 0.4 * Math.sin((x + z) / 11 + pz);

  /** Radial distance outside the shoreline (negative in the lake). */
  const shoreDist = (x: number, z: number): number => Math.hypot(x, z) - shoreRadiusAt(Math.atan2(z, x));

  const naturalHeight = (x: number, z: number): number => {
    const d = shoreDist(x, z);
    if (d < 0) {
      // A short steep bank, then the lakebed falls away to about 3 m under the water.
      return BANK - 0.9 * smoothstep(0, 1.5, -d) - 2.4 * smoothstep(1, 12, -d);
    }
    let y = BANK + BELT_RISE * smoothstep(0, BELT, d) + HILL * smoothstep(HILL_START, HILL_END, d);
    if (d > HILL_END - 2) y += 3 * plateauRoll(x, z) * smoothstep(HILL_END - 2, HILL_END + 12, d);
    return y;
  };

  // Return door on the boathouse's south wall, a flat apron around the boathouse front.
  const northShore = shoreRadiusAt(NORTH);
  const doorZ = northShore + DOOR_INLAND;
  const padY = naturalHeight(0, doorZ);
  const pad = { x0: -BOATHOUSE_HALF_W - 1.5, x1: BOATHOUSE_HALF_W + 1.5, z0: doorZ - 4, z1: doorZ + BOATHOUSE_DEPTH + 1 };
  const PAD_BLEND = 2.5;

  const landHeightAt = (x: number, z: number): number => {
    const y = naturalHeight(x, z);
    const dx = Math.max(pad.x0 - x, x - pad.x1, 0);
    const dz = Math.max(pad.z0 - z, z - pad.z1, 0);
    const w = 1 - smoothstep(0, PAD_BLEND, Math.hypot(dx, dz));
    return w <= 0 ? y : y + (padY - y) * w;
  };

  // Jetty: straight south from the north shore just east of the boathouse.
  let lo = 0;
  let hi = 60;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (shoreDist(JETTY_X, mid) < 0) lo = mid;
    else hi = mid;
  }
  const jettyShoreZ = (lo + hi) / 2;
  const jFromZ = jettyShoreZ + JETTY_INLAND;
  const jToZ = jettyShoreZ - JETTY_REACH;
  const deckY = landHeightAt(JETTY_X, jFromZ) + 0.12;
  const jetty: StarlakeLayout['jetty'] = { from: [JETTY_X, jFromZ], to: [JETTY_X, jToZ], width: JETTY_WIDTH, deckY };
  const halfW = JETTY_WIDTH / 2;
  const onDeck = (x: number, z: number): boolean => Math.abs(x - JETTY_X) <= halfW && z <= jFromZ && z >= jToZ;

  const heightAt = (x: number, z: number): number => (onDeck(x, z) ? deckY : landHeightAt(x, z));

  const returnDoor: Anchor = { position: [0, padY, doorZ], rotY: 0 };
  const boathouse: StarlakeLayout['boathouse'] = {
    x0: -BOATHOUSE_HALF_W,
    x1: BOATHOUSE_HALF_W,
    z0: doorZ - PORTAL.wallDepth,
    z1: doorZ + BOATHOUSE_DEPTH,
    floorY: padY,
    wallHeight: BOATHOUSE_WALL_H,
  };

  // Fireflies' meadow on the east shore, reaching down to the reeds at the water's edge.
  const eastShore = shoreRadiusAt(0);
  const meadow: StarlakeLayout['meadow'] = { center: [eastShore + 6, 0], radius: 7 };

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

  // Boathouse, split around the doorway and its vestibule (PORTAL.vestibuleDepth behind the threshold).
  const { x0: bx0, x1: bx1, z0: bz0, z1: bz1 } = boathouse;
  const vHalfW = PORTAL.doorWidth / 2;
  const gapHalf = vHalfW + 0.08;
  const vZ1 = doorZ + PORTAL.vestibuleDepth;
  const top = padY + BOATHOUSE_WALL_H + 2.5;
  addBox(bx0, -gapHalf, padY - 1, top, bz0, bz1);
  addBox(gapHalf, bx1, padY - 1, top, bz0, bz1);
  addBox(-gapHalf, gapHalf, padY - 1, top, vZ1 + 0.15, bz1);
  addBox(-vHalfW - 0.2, -vHalfW, padY, padY + PORTAL.doorHeight, doorZ, vZ1);
  addBox(vHalfW, vHalfW + 0.2, padY, padY + PORTAL.doorHeight, doorZ, vZ1);
  addBox(-vHalfW - 0.2, vHalfW + 0.2, padY, padY + PORTAL.doorHeight, vZ1, vZ1 + 0.2);

  // Jetty deck, side rails (from the deck's land end to the tip) and the rail across the tip. The rails are invisible
  // guards: they hold the player but never hide the boat or the lanterns from interaction.
  addBox(JETTY_X - halfW, JETTY_X + halfW, deckY - 0.3, deckY, jToZ, jFromZ);
  addBox(JETTY_X - halfW - RAIL_T, JETTY_X - halfW, deckY - 1, deckY + RAIL_H, jToZ - RAIL_T, jFromZ, true);
  addBox(JETTY_X + halfW, JETTY_X + halfW + RAIL_T, deckY - 1, deckY + RAIL_H, jToZ - RAIL_T, jFromZ, true);
  addBox(JETTY_X - halfW - RAIL_T, JETTY_X + halfW + RAIL_T, deckY - 1, deckY + RAIL_H, jToZ - RAIL_T, jToZ, true);

  // Invisible shoreline fence (guards): a ring of chords just outside the shoreline, cut open between the jetty rails.
  const fencePoint = (a: number): [number, number] => {
    const r = shoreRadiusAt(a) + FENCE_OFFSET;
    return [r * Math.cos(a), r * Math.sin(a)];
  };
  const addFence = (p: [number, number], q: [number, number], extendP: boolean, extendQ: boolean): void => {
    const dx = q[0] - p[0];
    const dz = q[1] - p[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) return;
    const ux = dx / len;
    const uz = dz / len;
    // Overlap neighbouring chords at their joints (but never into the jetty gap).
    const ep = extendP ? 0.15 : 0;
    const eq = extendQ ? 0.15 : 0;
    const ax = p[0] - ux * ep;
    const az = p[1] - uz * ep;
    const bx = q[0] + ux * eq;
    const bz = q[1] + uz * eq;
    const ya = landHeightAt(p[0], p[1]);
    const yb = landHeightAt(q[0], q[1]);
    const y0 = Math.min(ya, yb) - 1;
    const y1 = Math.max(ya, yb) + FENCE_H;
    colliders.push({
      center: [(ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2],
      size: [len + ep + eq, y1 - y0, FENCE_T],
      rotY: Math.atan2(-dz, dx),
      guard: true,
    });
  };
  const gapX0 = JETTY_X - halfW;
  const gapX1 = JETTY_X + halfW;
  for (let deg = 0; deg < 360; deg += FENCE_STEP_DEG) {
    const p = fencePoint((deg * Math.PI) / 180);
    const q = fencePoint(((deg + FENCE_STEP_DEG) * Math.PI) / 180);
    const nearJetty = p[1] > jToZ && q[1] > jToZ && Math.max(p[0], q[0]) > gapX0 && Math.min(p[0], q[0]) < gapX1;
    if (!nearJetty) {
      addFence(p, q, true, true);
      continue;
    }
    // Keep only the parts of this chord outside the jetty strip gapX0 < x < gapX1, cut exactly at its edges.
    const at = (x: number): [number, number] => [x, p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0])];
    const [left, right] = p[0] < q[0] ? [p, q] : [q, p];
    if (left[0] < gapX0) addFence(left, at(gapX0), true, false);
    if (right[0] > gapX1) addFence(at(gapX1), right, false, true);
  }

  // ==========================================================================
  // Walks from the 'magic-door' spawn
  // ==========================================================================
  const pt = (x: number, z: number): Waypoint => [x, heightAt(x, z), z];
  const shorePt = (a: number, d: number): Waypoint => {
    const r = shoreRadiusAt(a) + d;
    return pt(r * Math.cos(a), r * Math.sin(a));
  };
  /** Waypoints every ~0.25 rad along the ring `d` metres from the shore, from a0 to a1 inclusive. */
  const arc = (a0: number, a1: number, d: number): Waypoint[] => {
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 0.25));
    const out: Waypoint[] = [];
    for (let i = 0; i <= n; i++) out.push(shorePt(a0 + ((a1 - a0) * i) / n, d));
    return out;
  };
  const spawn = pt(0, doorZ - 1.5);
  // Round the inland end of the jetty rails on the way east.
  const pastJetty = pt(JETTY_X + 3, jFromZ + 2);
  const eastStart = Math.atan2(pastJetty[2], pastJetty[0]) - 0.15;
  const paths: StarlakeLayout['paths'] = {
    jetty: [spawn, pt(JETTY_X, jFromZ + 2), pt(JETTY_X, jFromZ - 1), pt(JETTY_X, jToZ + 0.8)],
    'east-shore': [spawn, pastJetty, ...arc(eastStart, -0.3, 5), shorePt(-0.3, 2.5)],
    'west-shore': [spawn, ...arc(NORTH + 0.25, Math.PI + 0.3, 5), shorePt(Math.PI + 0.3, 2.5)],
    meadow: [spawn, pastJetty, ...arc(eastStart, 0.25, 5), pt(meadow.center[0], meadow.center[1])],
  };

  return {
    heightAt,
    landHeightAt,
    returnDoor,
    paths,
    colliders,
    waterY,
    shoreRadiusAt,
    jetty,
    meadow,
    treeline,
    treelineHeight,
    boathouse,
  };
}
