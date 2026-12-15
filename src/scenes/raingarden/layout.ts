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
  greenhouse: { interior: THREE.Box3; door: Anchor };   // door anchor: threshold centre, +Z points into the greenhouse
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
  /** The rose arch straddling the east path: centre, opening across the path, depth along it. */
  arbour: { center: [number, number]; span: number; depth: number };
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
const HEDGE_H = 1.8;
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

const ARBOUR_X = 22;
const ARBOUR_SPAN = 3.7;
const ARBOUR_DEPTH = 0.8;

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
 * paths crossing at a round pond, flower beds, trees and flowering shrubs, a rose arch on the east path, the glass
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
  const greenhouse: RaingardenLayout['greenhouse'] = { interior, door: { position: [0, 0, GH.z0], rotY: 0 } };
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

  const arbour: RaingardenLayout['arbour'] = { center: [ARBOUR_X, 0], span: ARBOUR_SPAN, depth: ARBOUR_DEPTH };

  const flowerBeds: RaingardenLayout['flowerBeds'] = (
    [[-6, -30], [6, -30], [-16, -15], [16, -15], [-16, 16], [16, 17], [-31, 27], [31, -29]] as Array<[number, number]>
  ).map((center) => ({ center, radius: 3 }));

  const trees: RaingardenLayout['trees'] = (
    [[-30, -36], [34, -14], [-34, 12], [30, 34], [-22, 38], [12, -38]] as Array<[number, number]>
  ).map(([x, z]) => ({ x, z, scale: 0.85 + rng() * 0.35 }));

  const shrubs: RaingardenLayout['shrubs'] = (
    [[-10, 44.6], [11, 44.6], [-44.6, -25], [44.6, 25], [-44.6, 31], [44.6, -36], [-7, -44.6], [7.5, -44.6],
      [26, 4.2], [18, -4.2], [-24, 4.4], [-9, 29], [9, 29.5]] as Array<[number, number]>
  ).map(([x, z]) => ({ x, z, radius: 0.85 + rng() * 0.4 }));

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
    if (Math.abs(x - ARBOUR_X) < 2.8 && Math.abs(z) < 3) continue;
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
      const x = ARBOUR_X + (sx * ARBOUR_DEPTH) / 2;
      const z = (sz * ARBOUR_SPAN) / 2;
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
    arbour: [spawn, south, ...arc(-Math.PI / 2, 0), pt(14, 0), pt(ARBOUR_X + 3.5, 0)],
    birdhouse: [spawn, south, ...arc(-Math.PI / 2, -Math.PI), pt(-20, 0), pt(-40, 0)],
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
    trees,
    shrubs,
    copingRadius: POND_R + COPING_W,
  };
}
