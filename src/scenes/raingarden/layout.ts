import * as THREE from 'three';
import { PORTAL, RAINGARDEN } from '../../config';
import { mulberry32 } from '../../core/random';
import type { Box } from '../interior/layout';
import type { Anchor, Waypoint, WorldLayout } from '../world/types';

/** Linear rain fog (three's smoothstep fog), grey-green, 30 m to 160 m. */
export const FOG_NEAR = 30;
export const FOG_FAR = 160;

/** Half the width of every gravel path, metres. */
export const GRAVEL_HALF_WIDTH = 1.5;

export interface RaingardenLayout extends WorldLayout {
  greenhouse: {
    interior: THREE.Box3;
    door: Anchor;   // door anchor: threshold centre, +Z points into the greenhouse
    /** Wall height up to the eave; the gable roof rises from there to interior.max.y. */
    eaveHeight: number;
    /** Stepped boxes inside the glass following the gable (the rain clip); all within `interior`. */
    shelters: THREE.Box3[];
  };
  shed: { center: [number, number, number]; size: [number, number, number] };   // return door is in its north wall
  pond: { center: [number, number]; radius: number; waterY: number };
  puddles: Array<{ center: [number, number]; radius: number }>;   // RAINGARDEN.puddles, all on paths
  flowerBeds: Array<{ center: [number, number]; radius: number }>;
  isSheltered(p: THREE.Vector3Like): boolean;   // inside greenhouse.interior (plan 6 muffles the rain with it)
  paths: Record<'pond' | 'greenhouse' | 'arbour' | 'birdhouse', Waypoint[]>;
  /** Garden walls: inner faces at |x| = inner and |z| = inner; height above the path level; invisible guard on top. */
  walls: { inner: number; thickness: number; height: number; guard: number };
  /** The hedge planted along the inside of the walls: depth from the wall face, height. */
  hedge: { depth: number; height: number };
  /** Gravel path centrelines: straight segments plus a ring around the pond. */
  gravel: { segments: Array<[x0: number, z0: number, x1: number, z1: number]>; ringRadius: number };
  /** Horizontal distance to the nearest gravel path centreline. */
  gravelDistance(x: number, z: number): number;
  /** The rose arch straddling the south path: centre, opening across the path (along X), depth along it (Z). */
  arbour: { center: [number, number]; span: number; depth: number };
  /**
   * Flower borders lining the paths: straight runs (centre lines of the planted strips, parallel to the gravel), a
   * ring border round the pond area with gaps where the paths cross, and the flower patches that fill them.
   */
  borders: {
    runs: Array<[x0: number, z0: number, x1: number, z1: number]>;
    ring: { radius: number; gapHalfAngle: number };
    halfWidth: number;
    patches: Array<{ center: [number, number]; radius: number }>;
  };
  /** Loose drifts of flowers out on the lawns. */
  drifts: Array<{ center: [number, number]; radius: number }>;
  trees: Array<{ x: number; z: number; scale: number }>;
  shrubs: Array<{ x: number; z: number; radius: number }>;
  /** Pond coping (stone rim) outer radius. */
  copingRadius: number;
}

/** Garden wall inner face (|x|, |z|), thickness, height and the invisible guard above it. */
const WALL_IN = 48.2;
const WALL_T = 0.6;
const WALL_H = 2.6;
const WALL_GUARD = 1.4;
const HEDGE_DEPTH = 1.6;
const HEDGE_H = 1.5;
/** Hedge inner face. */
const HEDGE_IN = WALL_IN - HEDGE_DEPTH;

const POND_R = 6;
const COPING_W = 0.5;
const POND_WATER_Y = -0.22;
const POND_DEPTH = 0.7;
/** Gravel ring around the pond (centreline radius): its inner edge meets the coping. */
const RING_R = POND_R + COPING_W + GRAVEL_HALF_WIDTH;
const POND_GUARD_H = 1.6;
const POND_GUARD_SEGMENTS = 32;

/** Greenhouse footprint (outer), its door in the middle of the south wall. */
const GH = { x0: -6, x1: 6, z0: 33, z1: 40, height: 4 };
/** Interior box inset from the outer footprint (frame and glass). */
const GH_INSET = 0.1;

/** Shed against the south wall: half width, depth from the wall, front wall height. */
const SHED_HALF_W = 2.6;
const SHED_DEPTH = 3.6;
const SHED_H = 3.0;

/** Lawn swell: lawns rise up to this above the paths, blending from flat this far off the gravel edge. */
const LAWN_RISE = 0.42;
const LAWN_FLAT = 1.8;
const LAWN_BLEND = 3.7;

/** The rose arch over the south path, framing the view from the shed toward the pond. */
const ARBOUR_Z = -25;
const ARBOUR_SPAN = 3.7;
const ARBOUR_DEPTH = 0.8;
/** Borders: strip centre this far from a path centreline, half its width, patch spacing and radius. */
const BORDER_OFFSET = 2.65;
const BORDER_HALF = 0.9;
const BORDER_STEP = 1.9;
const BORDER_PATCH_R = 0.9;
/** Grid spacing of the drifts and shrubs filling the open lawns. */
const LAWN_FILL_STEP = 5.5;
/** Greenhouse eave height; stepped rain-clip boxes above it. */
const GH_EAVE = 2.6;
const GH_SHELTER_STEPS = 6;

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function segDistance(x: number, z: number, s: [number, number, number, number]): number {
  const [x0, z0, x1, z1] = s;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const t = Math.min(1, Math.max(0, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
  const ex = x - (x0 + dx * t);
  const ez = z - (z0 + dz * t);
  return Math.sqrt(ex * ex + ez * ez);
}

/** 0 inside the rectangle, rising to 1 over `blend` metres outside it. */
function rectBlend(x: number, z: number, r: { x0: number; x1: number; z0: number; z1: number }, blend: number): number {
  const dx = Math.max(r.x0 - x, x - r.x1, 0);
  const dz = Math.max(r.z0 - z, z - r.z1, 0);
  if (dx >= blend || dz >= blend) return 1;
  return smoothstep(0, blend, Math.sqrt(dx * dx + dz * dz));
}

/**
 * The walled rain garden: a 100 x 100 m square of lawns behind brick walls with a hedge along their inside, gravel
 * paths crossing at a round pond, flower borders, beds and drifts, trees and flowering shrubs, a rose arch on the south path, the glass
 * greenhouse in the north and the potting shed with the return door by the south wall. The paths are flat at y = 0
 * (so the puddles on them lie flat); the lawns swell gently between them.
 */
export function createRaingardenLayout(seed: number = RAINGARDEN.seed): RaingardenLayout {
  const rng = mulberry32(seed);

  // ==========================================================================
  // Gravel paths
  // ==========================================================================
  const shedFront = -WALL_IN + SHED_DEPTH;
  const gravel: RaingardenLayout['gravel'] = {
    segments: [
      [0, shedFront, 0, -RING_R],
      [0, RING_R, 0, GH.z0],
      [-HEDGE_IN, 0, -RING_R, 0],
      [RING_R, 0, HEDGE_IN, 0],
    ],
    ringRadius: RING_R,
  };
  const gravelDistance = (x: number, z: number): number => {
    let d = Math.abs(Math.sqrt(x * x + z * z) - RING_R);
    for (const s of gravel.segments) d = Math.min(d, segDistance(x, z, s));
    return d;
  };

  // ==========================================================================
  // Ground
  // ==========================================================================
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;
  const lawnSwell = (x: number, z: number): number =>
    LAWN_RISE * (0.5 + 0.5 * (0.6 * Math.sin(x / 9.3 + p1) * Math.cos(z / 7.7 + p2) + 0.4 * Math.sin((x - z) / 5.1 + p3)));
  const ghPad = { x0: GH.x0 - 1.5, x1: GH.x1 + 1.5, z0: GH.z0 - 1.5, z1: GH.z1 + 1.5 };
  const shedPad = { x0: -SHED_HALF_W - 1.5, x1: SHED_HALF_W + 1.5, z0: -WALL_IN - 1, z1: shedFront + 2.5 };
  const pond: RaingardenLayout['pond'] = { center: [0, 0], radius: POND_R, waterY: POND_WATER_Y };

  const heightAt = (x: number, z: number): number => {
    const px = x - pond.center[0];
    const pz = z - pond.center[1];
    const d2 = px * px + pz * pz;
    if (d2 < POND_R * POND_R) return -POND_DEPTH * smoothstep(0, 1.2, POND_R - Math.sqrt(d2));
    const g = gravelDistance(x, z);
    if (g < GRAVEL_HALF_WIDTH + LAWN_FLAT) return 0;
    const m = smoothstep(GRAVEL_HALF_WIDTH + LAWN_FLAT, GRAVEL_HALF_WIDTH + LAWN_FLAT + LAWN_BLEND, g)
      * rectBlend(x, z, ghPad, 3) * rectBlend(x, z, shedPad, 3);
    return m <= 0 ? 0 : m * lawnSwell(x, z);
  };

  // ==========================================================================
  // Buildings
  // ==========================================================================
  const interior = new THREE.Box3(
    new THREE.Vector3(GH.x0 + GH_INSET, -0.3, GH.z0 + GH_INSET * 0.5),
    new THREE.Vector3(GH.x1 - GH_INSET, GH.height, GH.z1 - GH_INSET),
  );
  // Rain clip: the walls' box up to the eave, then steps up the gable. Each step reaches the roof at its mid height,
  // so the clip departs from the sloped glass by at most half a step either way.
  const rise = interior.max.y - GH_EAVE;
  const ghCz = (interior.min.z + interior.max.z) / 2;
  const halfIn = (interior.max.z - interior.min.z) / 2;
  const shelters: THREE.Box3[] = [
    new THREE.Box3(interior.min.clone(), new THREE.Vector3(interior.max.x, GH_EAVE, interior.max.z)),
  ];
  for (let k = 1; k <= GH_SHELTER_STEPS; k++) {
    const y0 = GH_EAVE + (rise * (k - 1)) / GH_SHELTER_STEPS;
    const y1 = GH_EAVE + (rise * k) / GH_SHELTER_STEPS;
    const hz = halfIn * (1 - (k - 0.5) / GH_SHELTER_STEPS);
    shelters.push(new THREE.Box3(
      new THREE.Vector3(interior.min.x, y0, ghCz - hz),
      new THREE.Vector3(interior.max.x, y1, ghCz + hz),
    ));
  }
  const greenhouse: RaingardenLayout['greenhouse'] = {
    interior, door: { position: [0, 0, GH.z0], rotY: 0 }, eaveHeight: GH_EAVE, shelters,
  };
  const isSheltered = (p: THREE.Vector3Like): boolean =>
    p.x >= interior.min.x && p.x <= interior.max.x && p.y >= interior.min.y && p.y <= interior.max.y
    && p.z >= interior.min.z && p.z <= interior.max.z;

  // Return door in the shed's north wall (its face PORTAL.wallDepth north of the threshold), facing the garden.
  const doorZ = shedFront - PORTAL.wallDepth;
  const returnDoor: Anchor = { position: [0, 0, doorZ], rotY: Math.PI };
  const shed: RaingardenLayout['shed'] = {
    center: [0, SHED_H / 2, (-WALL_IN + shedFront) / 2],
    size: [SHED_HALF_W * 2, SHED_H, SHED_DEPTH],
  };

  const arbour: RaingardenLayout['arbour'] = { center: [0, ARBOUR_Z], span: ARBOUR_SPAN, depth: ARBOUR_DEPTH };

  const flowerBeds: RaingardenLayout['flowerBeds'] = (
    [[-9.5, -33], [9.5, -33], [-16, -15], [16, -15], [-16, 16], [16, 17], [-31, 27], [31, -29]] as Array<[number, number]>
  ).map((center) => ({ center, radius: 3 }));

  const drifts: RaingardenLayout['drifts'] = (
    [[-26, -24], [25, -22], [-24, 24], [22, 27], [-38, -7], [38, 8], [36, -24], [-8, -40.5]] as Array<[number, number]>
  ).map((center) => ({ center, radius: 2.2 }));

  const trees: RaingardenLayout['trees'] = (
    [[-30, -36], [34, -14], [-34, 12], [30, 34], [-22, 38], [16, -40], [40, -41], [-41, -42], [38, 40], [-12, 24]] as
      Array<[number, number]>
  ).map(([x, z]) => ({ x, z, scale: 0.85 + rng() * 0.35 }));

  // Shrubs in front of the hedge, behind the borders (5.2 m off the paths) and on the diagonals round the pond.
  const shrubs: RaingardenLayout['shrubs'] = (
    [[-10, 44.6], [11, 44.6], [-25, 44.6], [25, 44.6], [-44.6, -25], [44.6, 25], [-44.6, 31], [44.6, -36],
      [44.6, 10], [-44.6, -10], [-7, -44.6], [7.5, -44.6], [30, -44.6], [-20, -44.6],
      [-5.2, -38], [5.2, -38], [-5.2, -17], [5.2, -17], [-5.2, 16], [5.2, 24], [-9, 29], [9, 29.5],
      [18, 5.2], [26, -5.2], [34, 5.2], [41, -5.2], [-18, -5.2], [-26, 5.2], [-34, -5.2], [-41, 5.2],
      [9.2, 9.2], [-9.2, 9.2], [9.2, -9.2], [-9.2, -9.2]] as Array<[number, number]>
  ).map(([x, z]) => ({ x, z, radius: 0.85 + rng() * 0.4 }));

  // Fill the open lawns: a jittered grid of flower drifts with the odd flowering shrub, kept off the paths and their
  // borders, the pond, beds, trees, the greenhouse, the shed and the hedge.
  const clearOf = (x: number, z: number, list: Array<{ x: number; z: number }>, d: number): boolean =>
    list.every((q) => (q.x - x) ** 2 + (q.z - z) ** 2 > d * d);
  const beds = flowerBeds.map((b) => ({ x: b.center[0], z: b.center[1] }));
  const lawnStarts = [{ x: 22, z: 40 }, { x: 22, z: -40 }, { x: 40, z: 18 }, { x: -40, z: -18 }, { x: -40, z: 40 }];
  for (let gx = -42; gx <= 42; gx += LAWN_FILL_STEP) {
    for (let gz = -42; gz <= 42; gz += LAWN_FILL_STEP) {
      const x = gx + (rng() - 0.5) * 3.5;
      const z = gz + (rng() - 0.5) * 3.5;
      const radius = 1.6 + rng() * 0.9;
      const asShrub = rng() < 0.25;
      if (gravelDistance(x, z) < 4.6 + (asShrub ? 1 : radius)) continue;
      if (Math.max(Math.abs(x), Math.abs(z)) > HEDGE_IN - radius - 0.8) continue;
      if (x > GH.x0 - 3 && x < GH.x1 + 3 && z > GH.z0 - 3) continue;
      if (Math.abs(x) < SHED_HALF_W + 3 && z < -WALL_IN + SHED_DEPTH + 3) continue;
      if (!clearOf(x, z, beds, 3 + radius) || !clearOf(x, z, trees, 3.2 + radius * 0.5)) continue;
      if (!clearOf(x, z, shrubs, 2 + radius * 0.6)) continue;
      if (!drifts.every((d) => Math.hypot(d.center[0] - x, d.center[1] - z) > d.radius + radius + 1.2)) continue;
      if (asShrub && clearOf(x, z, lawnStarts, 3.5)) shrubs.push({ x, z, radius: 0.85 + rng() * 0.4 });
      else drifts.push({ center: [x, z], radius });
    }
  }

  // Flower borders either side of the straight paths (open round the arch and at the path ends) and round the
  // pond area outside the gravel ring.
  const o = BORDER_OFFSET;
  const runs: RaingardenLayout['borders']['runs'] = [];
  for (const s of [-1, 1]) {
    runs.push([s * o, -41, s * o, ARBOUR_Z - 1.6], [s * o, ARBOUR_Z + 1.6, s * o, -13]);
    runs.push([s * o, 13, s * o, GH.z0 - 2.5]);
    runs.push([13, s * o, HEDGE_IN - 3, s * o], [-(HEDGE_IN - 3), s * o, -13, s * o]);
  }
  const ringR = RING_R + BORDER_OFFSET;
  const gapHalfAngle = Math.asin((GRAVEL_HALF_WIDTH + 2.2) / ringR);
  const patches: RaingardenLayout['borders']['patches'] = [];
  for (const [x0, z0, x1, z1] of runs) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / BORDER_STEP));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      patches.push({ center: [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t], radius: BORDER_PATCH_R });
    }
  }
  for (let q = 0; q < 4; q++) {
    const a0 = (q * Math.PI) / 2 + gapHalfAngle;
    const a1 = ((q + 1) * Math.PI) / 2 - gapHalfAngle;
    const n = Math.max(1, Math.round(((a1 - a0) * ringR) / BORDER_STEP));
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      patches.push({ center: [ringR * Math.cos(a), ringR * Math.sin(a)], radius: BORDER_PATCH_R });
    }
  }
  const borders: RaingardenLayout['borders'] = {
    runs, ring: { radius: ringR, gapHalfAngle }, halfWidth: BORDER_HALF, patches,
  };

  // ==========================================================================
  // Puddles: on the gravel, clear of the pond, the doors, the arch and each other
  // ==========================================================================
  const straight = gravel.segments.map((s) => ({ s, len: Math.hypot(s[2] - s[0], s[3] - s[1]) }));
  const ringLen = 2 * Math.PI * RING_R;
  const total = straight.reduce((a, b) => a + b.len, 0) + ringLen;
  const puddles: RaingardenLayout['puddles'] = [];
  for (let tries = 0; puddles.length < RAINGARDEN.puddles; tries++) {
    if (tries > 5000) throw new Error('raingarden: could not place the puddles');
    let pick = rng() * total;
    let x: number;
    let z: number;
    const lateral = (rng() - 0.5) * 0.8;
    const radius = 0.8 + rng() * 0.5;
    const seg = straight.find((q) => (pick -= q.len) < 0);
    if (seg) {
      const t = rng();
      const [x0, z0, x1, z1] = seg.s;
      const ux = (x1 - x0) / seg.len;
      const uz = (z1 - z0) / seg.len;
      x = x0 + (x1 - x0) * t - uz * lateral;
      z = z0 + (z1 - z0) * t + ux * lateral;
    } else {
      const a = rng() * Math.PI * 2;
      x = (RING_R + lateral) * Math.cos(a);
      z = (RING_R + lateral) * Math.sin(a);
    }
    if (Math.hypot(x, z) - radius <= POND_R + COPING_W + 0.2) continue;
    if (Math.hypot(x, z - doorZ) < 5) continue;
    if (z > GH.z0 - 3.5 && Math.abs(x) < 3) continue;
    if (Math.abs(x) < 3 && Math.abs(z - ARBOUR_Z) < 2.8) continue;
    if (Math.abs(x) > HEDGE_IN - 2.5) continue;
    if (puddles.some((p) => Math.hypot(x - p.center[0], z - p.center[1]) < radius + p.radius + 1.5)) continue;
    puddles.push({ center: [x, z], radius });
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

  // Garden walls (overlapping at the corners), each with an invisible guard on top.
  const outer = WALL_IN + WALL_T;
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [-outer, -WALL_IN] : [WALL_IN, outer];
    addBox(-outer, outer, -1, WALL_H, a, b);
    addBox(-outer, outer, WALL_H, WALL_H + WALL_GUARD, a, b, true);
    addBox(a, b, -1, WALL_H, -outer, outer);
    addBox(a, b, WALL_H, WALL_H + WALL_GUARD, -outer, outer, true);
  }

  // The hedge along the inside of the walls, open where the shed stands.
  const shedGap = SHED_HALF_W + 0.05;
  addBox(-WALL_IN, WALL_IN, -1, HEDGE_H, HEDGE_IN, WALL_IN);
  addBox(-WALL_IN, -shedGap, -1, HEDGE_H, -WALL_IN, -HEDGE_IN);
  addBox(shedGap, WALL_IN, -1, HEDGE_H, -WALL_IN, -HEDGE_IN);
  addBox(-WALL_IN, -HEDGE_IN, -1, HEDGE_H, -HEDGE_IN, HEDGE_IN);
  addBox(HEDGE_IN, WALL_IN, -1, HEDGE_H, -HEDGE_IN, HEDGE_IN);

  // Shed, split around the doorway and its vestibule (PORTAL.vestibuleDepth behind the threshold, toward -Z).
  const bx0 = -SHED_HALF_W;
  const bx1 = SHED_HALF_W;
  const bz0 = -WALL_IN;
  const bz1 = shedFront;
  const vHalfW = PORTAL.doorWidth / 2;
  const gapHalf = vHalfW + 0.08;
  const vZ = doorZ - PORTAL.vestibuleDepth;
  const top = SHED_H + 1.2;
  addBox(bx0, -gapHalf, -1, top, bz0, bz1);
  addBox(gapHalf, bx1, -1, top, bz0, bz1);
  addBox(-gapHalf, gapHalf, -1, top, bz0, vZ - 0.15);
  addBox(-vHalfW - 0.2, -vHalfW, 0, PORTAL.doorHeight, vZ, doorZ);
  addBox(vHalfW, vHalfW + 0.2, 0, PORTAL.doorHeight, vZ, doorZ);
  addBox(-vHalfW - 0.2, vHalfW + 0.2, 0, PORTAL.doorHeight, vZ - 0.2, vZ);

  // Invisible guard ring on the pond coping: chords of a circle at the coping's middle.
  const guardR = POND_R + COPING_W / 2;
  for (let i = 0; i < POND_GUARD_SEGMENTS; i++) {
    const a = ((i + 0.5) / POND_GUARD_SEGMENTS) * Math.PI * 2;
    const len = 2 * guardR * Math.tan(Math.PI / POND_GUARD_SEGMENTS) + 0.1;
    colliders.push({
      center: [pond.center[0] + guardR * Math.cos(a), POND_GUARD_H / 2 - 0.5, pond.center[1] + guardR * Math.sin(a)],
      size: [COPING_W, POND_GUARD_H + 1, len],
      rotY: -a,
      guard: true,
    });
  }

  // Tree trunks, shrubs and the rose arch's four posts.
  for (const t of trees) {
    const y = heightAt(t.x, t.z);
    colliders.push({ center: [t.x, y + 2, t.z], size: [0.6 * t.scale, 4, 0.6 * t.scale] });
  }
  for (const s of shrubs) {
    const y = heightAt(s.x, s.z);
    colliders.push({ center: [s.x, y + 0.6, s.z], size: [s.radius * 1.5, 1.2 + 1, s.radius * 1.5] });
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = (sx * ARBOUR_SPAN) / 2;
      const z = ARBOUR_Z + (sz * ARBOUR_DEPTH) / 2;
      colliders.push({ center: [x, 1.3, z], size: [0.16, 2.6 + 0.4, 0.16] });
    }
  }

  // ==========================================================================
  // Walks from the 'magic-door' spawn
  // ==========================================================================
  const pt = (x: number, z: number): Waypoint => [x, heightAt(x, z), z];
  /** Waypoints every ~0.25 rad along the gravel ring, from azimuth a0 to a1 inclusive (azimuth atan2(z, x)). */
  const arc = (a0: number, a1: number): Waypoint[] => {
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 0.25));
    const out: Waypoint[] = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      out.push(pt(RING_R * Math.cos(a), RING_R * Math.sin(a)));
    }
    return out;
  };
  const spawn = pt(0, doorZ + 1.5);
  const south = pt(0, -RING_R - 2);
  const paths: RaingardenLayout['paths'] = {
    pond: [spawn, pt(0, -14), pt(0, -(POND_R + COPING_W + 0.7))],
    // Through the arch and on 7 m: looking back south (yaw 0, as __goPlace leaves the player) the whole arch frames
    // the shed.
    arbour: [spawn, pt(0, ARBOUR_Z - 4), pt(0, ARBOUR_Z + 7)],
    // East along the path, then south across the lawn to stop 3.5 m short of the tree (34, -14) that carries the
    // birdhouse: the last leg heads -Z, as does yaw 0 (where __goPlace leaves the player), so it is straight ahead.
    birdhouse: [spawn, south, ...arc(-Math.PI / 2, 0), pt(20, 0), pt(34, 0), pt(34, -10.5)],
    greenhouse: [
      spawn, south, ...arc(-Math.PI / 2, Math.PI / 2), pt(0, RING_R + 4), pt(0, GH.z0 - 1.2),
      pt(0, (GH.z0 + GH.z1) / 2),
    ],
  };

  return {
    heightAt,
    returnDoor,
    paths,
    colliders,
    greenhouse,
    shed,
    pond,
    puddles,
    flowerBeds,
    isSheltered,
    walls: { inner: WALL_IN, thickness: WALL_T, height: WALL_H, guard: WALL_GUARD },
    hedge: { depth: HEDGE_DEPTH, height: HEDGE_H },
    gravel,
    gravelDistance,
    arbour,
    borders,
    drifts,
    trees,
    shrubs,
    copingRadius: POND_R + COPING_W,
  };
}
