import { INTERIOR, PORTAL } from '../../config';

export type RoomId = 'hall' | 'study' | 'bedroom' | 'terrace';
export type ShellGroup = RoomId | 'exterior';

export interface Box {
  center: [number, number, number];
  size: [number, number, number];
  rotY?: number;
  tiltX?: number;
  /**
   * An invisible guard (a tall wall over a low railing, a shoreline fence): blocks the player but never occludes
   * interaction. Colliders built from Box pass it to PhysicsWorld.addBox(..., { guard }).
   */
  guard?: boolean;
}

export interface ShellBox extends Box {
  color: number;
  group?: ShellGroup;
}

export interface Layout {
  /** Visible shell pieces (floors, walls with openings, ceilings, stairs) with a palette colour each. */
  shell: ShellBox[];
  /** Physics boxes: shell, stair ramps (tilted, under the visible steps), window blockers, railing guards. */
  colliders: Box[];
  rooms: Record<RoomId, { center: [number, number, number]; floorY: number }>;
  /** Waypoints from the front-door spawn to each room centre (used by the walk test and __goRoom). */
  paths: Record<RoomId, Array<[number, number, number]>>;
  frontDoor: { position: [number, number, number]; yaw: number };
  magicDoor: { position: [number, number, number]; rotY: number };
  windows: Box[];
}

/** Warm, cosy hand-painted castle interior palette. */
export const INTERIOR_PALETTE = {
  stoneFloor: 0x8b7d6b,
  woodFloor: 0x9b6d46,
  terraceDeck: 0x8d7258,
  plasterHall: 0xdcc7a4,
  plasterStudy: 0xc9b998,
  plasterBedroom: 0xe2cfb4,
  beamWood: 0x5c3e28,
  trimWood: 0x6f4a2e,
  stairWood: 0x8a5d3b,
  railingWood: 0x6d472c,
  slateRoof: 0x566070,
  brickChimney: 0x9e5842,
  turretWall: 0xcbb79b,
  copperCap: 0x5f8f7d,
  ceilingWood: 0x7a5538,
};

interface Opening {
  /** Span along the wall's horizontal axis (X for Z-walls, Z for X-walls). */
  from: number;
  to: number;
  y0: number;
  y1: number;
  kind: 'door' | 'window';
  noTrim?: boolean;
}

const WALL_T = 0.3;
const INNER_WALL_T = 0.24;

export function createLayout(): Layout {
  const shell: ShellBox[] = [];
  const colliders: Box[] = [];
  const windows: Box[] = [];

  const H_W = INTERIOR.hall.width / 2;   // 7
  const H_D = INTERIOR.hall.depth / 2;   // 5
  const H_H = INTERIOR.hall.height;      // 4.5
  const F2_Y = INTERIOR.upperFloorY;     // 4.8
  const SLAB = INTERIOR.slab;            // 0.3
  const R_H = INTERIOR.room.height;      // 3.6
  const F2_TOP = F2_Y + R_H;             // 8.4
  const TER_Y = INTERIOR.terraceY;       // 9.0
  const RAIL_H = INTERIOR.railingHeight; // 1.1

  const addShell = (
    x0: number, x1: number,
    y0: number, y1: number,
    z0: number, z1: number,
    color: number,
    group: ShellGroup,
    withCollider = true,
  ) => {
    const sx = x1 - x0;
    const sy = y1 - y0;
    const sz = z1 - z0;
    if (sx <= 1e-4 || sy <= 1e-4 || sz <= 1e-4) return;
    const box: Box = {
      center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
      size: [sx, sy, sz],
    };
    shell.push({ ...box, color, group });
    if (withCollider) colliders.push(box);
  };

  const addCollider = (
    x0: number, x1: number,
    y0: number, y1: number,
    z0: number, z1: number,
  ) => {
    colliders.push({
      center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
      size: [x1 - x0, y1 - y0, z1 - z0],
    });
  };

  /** Builds a wall parallel to the X axis (fixed Z span [z0, z1]) with rectangular door/window cutouts. */
  const addWallAlongX = (
    x0: number, x1: number,
    y0: number, y1: number,
    z0: number, z1: number,
    openings: Opening[],
    color: number,
    group: ShellGroup,
  ) => {
    const sorted = [...openings].sort((a, b) => a.from - b.from);
    let cursor = x0;
    for (const op of sorted) {
      if (op.from > cursor) addShell(cursor, op.from, y0, y1, z0, z1, color, group);
      if (op.y0 > y0) addShell(op.from, op.to, y0, op.y0, z0, z1, color, group);
      if (op.y1 < y1) addShell(op.from, op.to, op.y1, y1, z0, z1, color, group);

      // Wood trim around the opening
      const trim = 0.09;
      const trimZ0 = z0 - 0.03;
      const trimZ1 = z1 + 0.03;
      addShell(op.from, op.from + trim, op.y0, op.y1, trimZ0, trimZ1, INTERIOR_PALETTE.trimWood, group, false);
      addShell(op.to - trim, op.to, op.y0, op.y1, trimZ0, trimZ1, INTERIOR_PALETTE.trimWood, group, false);
      addShell(op.from, op.to, op.y1 - trim, op.y1, trimZ0, trimZ1, INTERIOR_PALETTE.trimWood, group, false);
      if (op.kind === 'window') {
        addShell(op.from - 0.05, op.to + 0.05, op.y0, op.y0 + trim, trimZ0 - 0.04, trimZ1 + 0.04, INTERIOR_PALETTE.trimWood, group, false);
        // Vertical & horizontal muntin bars
        const mx = (op.from + op.to) / 2;
        const my = (op.y0 + op.y1) / 2;
        addShell(mx - 0.03, mx + 0.03, op.y0 + trim, op.y1 - trim, (z0 + z1) / 2 - 0.03, (z0 + z1) / 2 + 0.03, INTERIOR_PALETTE.trimWood, group, false);
        addShell(op.from + trim, op.to - trim, my - 0.03, my + 0.03, (z0 + z1) / 2 - 0.03, (z0 + z1) / 2 + 0.03, INTERIOR_PALETTE.trimWood, group, false);
        const winBox: Box = {
          center: [(op.from + op.to) / 2, (op.y0 + op.y1) / 2, (z0 + z1) / 2],
          size: [op.to - op.from, op.y1 - op.y0, z1 - z0],
        };
        windows.push(winBox);
        colliders.push(winBox);
      }
      cursor = op.to;
    }
    if (cursor < x1) addShell(cursor, x1, y0, y1, z0, z1, color, group);
  };

  /** Builds a wall parallel to the Z axis (fixed X span [x0, x1]) with rectangular door/window cutouts. */
  const addWallAlongZ = (
    x0: number, x1: number,
    y0: number, y1: number,
    z0: number, z1: number,
    openings: Opening[],
    color: number,
    group: ShellGroup,
  ) => {
    const sorted = [...openings].sort((a, b) => a.from - b.from);
    let cursor = z0;
    for (const op of sorted) {
      if (op.from > cursor) addShell(x0, x1, y0, y1, cursor, op.from, color, group);
      if (op.y0 > y0) addShell(x0, x1, y0, op.y0, op.from, op.to, color, group);
      if (op.y1 < y1) addShell(x0, x1, op.y1, y1, op.from, op.to, color, group);

      const trim = 0.09;
      const trimX0 = x0 - 0.03;
      const trimX1 = x1 + 0.03;
      if (!op.noTrim) {
        addShell(trimX0, trimX1, op.y0, op.y1, op.from, op.from + trim, INTERIOR_PALETTE.trimWood, group, false);
        addShell(trimX0, trimX1, op.y0, op.y1, op.to - trim, op.to, INTERIOR_PALETTE.trimWood, group, false);
        addShell(trimX0, trimX1, op.y1 - trim, op.y1, op.from, op.to, INTERIOR_PALETTE.trimWood, group, false);
      }
      if (op.kind === 'window') {
        addShell(trimX0 - 0.04, trimX1 + 0.04, op.y0, op.y0 + trim, op.from - 0.05, op.to + 0.05, INTERIOR_PALETTE.trimWood, group, false);
        const mz = (op.from + op.to) / 2;
        const my = (op.y0 + op.y1) / 2;
        addShell((x0 + x1) / 2 - 0.03, (x0 + x1) / 2 + 0.03, op.y0 + trim, op.y1 - trim, mz - 0.03, mz + 0.03, INTERIOR_PALETTE.trimWood, group, false);
        addShell((x0 + x1) / 2 - 0.03, (x0 + x1) / 2 + 0.03, my - 0.03, my + 0.03, op.from + trim, op.to - trim, INTERIOR_PALETTE.trimWood, group, false);
        const winBox: Box = {
          center: [(x0 + x1) / 2, (op.y0 + op.y1) / 2, (op.from + op.to) / 2],
          size: [x1 - x0, op.y1 - op.y0, op.to - op.from],
        };
        windows.push(winBox);
        colliders.push(winBox);
      }
      cursor = op.to;
    }
    if (cursor < z1) addShell(x0, x1, y0, y1, cursor, z1, color, group);
  };

  /**
   * Builds a straight staircase climbing in +X from (x0, y0) to (x1, y1) across z in [z0, z1].
   * Visual treads are step boxes (no colliders); physics uses a single smooth tilted ramp box.
   */
  const addStairFlightX = (
    x0: number, x1: number,
    y0: number, y1: number,
    z0: number, z1: number,
    group: ShellGroup,
  ) => {
    const run = x1 - x0;
    const rise = y1 - y0;
    const width = z1 - z0;
    const zMid = (z0 + z1) / 2;
    const slope = Math.atan2(rise, run);
    const hyp = Math.hypot(run, rise) + 0.1;
    const halfThick = 0.14;

    // Smooth tilted ramp collider whose top face passes through (x0, y0) and (x1, y1).
    colliders.push({
      center: [
        (x0 + x1) / 2 + Math.sin(slope) * halfThick,
        (y0 + y1) / 2 - Math.cos(slope) * halfThick,
        zMid,
      ],
      size: [width, halfThick * 2, hyp],
      rotY: -Math.PI / 2,
      tiltX: slope,
    });

    // Visible steps (each riser ~0.24 m)
    const steps = Math.round(rise / 0.24);
    const stepDx = run / steps;
    const stepDy = rise / steps;
    for (let i = 0; i < steps; i++) {
      const sx0 = x0 + i * stepDx;
      const sx1 = sx0 + stepDx + 0.03;
      const sy1 = y0 + (i + 1) * stepDy;
      const sy0 = Math.max(y0, sy1 - stepDy - 0.18);
      addShell(sx0, sx1, sy0, sy1, z0, z1, INTERIOR_PALETTE.stairWood, group, false);
    }

    // Side stringer beam along the open (+Z) edge
    shell.push({
      center: [
        (x0 + x1) / 2 + Math.sin(slope) * 0.18,
        (y0 + y1) / 2 - Math.cos(slope) * 0.18,
        z1 - 0.06,
      ],
      size: [0.12, 0.28, hyp],
      rotY: -Math.PI / 2,
      tiltX: slope,
      color: INTERIOR_PALETTE.beamWood,
      group,
    });

    // Handrail posts & sloped top rail along the open (+Z) edge
    for (let p = 0; p <= 4; p++) {
      const u = p / 4;
      const px = x0 + u * run;
      const py = y0 + u * rise;
      addShell(px - 0.04, px + 0.04, py, py + 0.95, z1 - 0.1, z1, INTERIOR_PALETTE.railingWood, group, false);
    }
    shell.push({
      center: [(x0 + x1) / 2, (y0 + y1) / 2 + 0.95, z1 - 0.05],
      size: [0.09, 0.08, hyp],
      rotY: -Math.PI / 2,
      tiltX: slope,
      color: INTERIOR_PALETTE.railingWood,
      group,
    });
  };

  // ============================================================================
  // 1. GROUND FLOOR — HALL (x: -7..7, z: -5..5, y: 0..4.5)
  // ============================================================================
  addShell(-H_W - WALL_T, H_W + WALL_T, -SLAB, 0, -H_D - WALL_T, H_D + WALL_T, INTERIOR_PALETTE.stoneFloor, 'hall');

  // South wall (+Z = 5..5.3) with front door at x = -0.8..0.8 and flanking windows
  addWallAlongX(-H_W - WALL_T, H_W + WALL_T, 0, H_H, H_D, H_D + WALL_T, [
    { from: -5.4, to: -3.2, y0: 1.1, y1: 3.3, kind: 'window' },
    { from: -0.8, to: 0.8, y0: 0, y1: 2.55, kind: 'door' },
    { from: 3.2, to: 5.4, y0: 1.1, y1: 3.3, kind: 'window' },
  ], INTERIOR_PALETTE.plasterHall, 'hall');
  // Closed front door backing collider (behind the door leaf at z = 5.0 so the player cannot walk out)
  addCollider(-0.8, 0.8, 0, 2.55, H_D + 0.14, H_D + 0.28);

  // North wall (-Z = -5.3..-5) with stairwell window
  addWallAlongX(-H_W - WALL_T, H_W + WALL_T, 0, H_H, -H_D - WALL_T, -H_D, [
    { from: -1.6, to: 1.6, y0: 1.8, y1: 3.9, kind: 'window' },
  ], INTERIOR_PALETTE.plasterHall, 'hall');

  // West wall (-X = -7.3..-7) with north window; south part solid for fireplace
  addWallAlongZ(-H_W - WALL_T, -H_W, 0, H_H, -H_D, H_D, [
    { from: -3.8, to: -1.8, y0: 1.3, y1: 3.4, kind: 'window' },
  ], INTERIOR_PALETTE.plasterHall, 'hall');

  // East wall (+X = 7..7.3) with magic door opening (z = -0.96..0.36) and south window
  const magicDoorZ = -0.3;
  const mdHalfW = PORTAL.doorWidth / 2;
  const mdZ0 = magicDoorZ - mdHalfW; // -0.96
  const mdZ1 = magicDoorZ + mdHalfW; // 0.36
  addWallAlongZ(H_W, H_W + WALL_T, 0, H_H, -H_D, H_D, [
    { from: mdZ0, to: mdZ1, y0: 0, y1: PORTAL.doorHeight, kind: 'door', noTrim: true },
    { from: 1.8, to: 3.8, y0: 1.3, y1: 3.4, kind: 'window' },
  ], INTERIOR_PALETTE.plasterHall, 'hall');

  // Vestibule colliders behind the magic door (x = 7.3..7.3 + vestibuleDepth)
  const vestX0 = H_W + WALL_T;
  const vestX1 = vestX0 + PORTAL.vestibuleDepth;
  const vestPad = 0.2;
  addCollider(vestX0, vestX1 + vestPad, -SLAB, 0, mdZ0 - vestPad, mdZ1 + vestPad); // floor (flush edge-to-edge with hall floor)
  addCollider(vestX0, vestX1, 0, PORTAL.doorHeight, mdZ0 - vestPad, mdZ0); // north side
  addCollider(vestX0, vestX1, 0, PORTAL.doorHeight, mdZ1, mdZ1 + vestPad); // south side
  addCollider(vestX1, vestX1 + vestPad, 0, PORTAL.doorHeight, mdZ0 - vestPad, mdZ1 + vestPad); // back wall

  // Exposed dark timber ceiling beams across the hall (visual only, well above head)
  for (const bx of [-4.5, -1.5, 1.5, 4.5]) {
    addShell(bx - 0.14, bx + 0.14, H_H - 0.26, H_H, -2.9, H_D, INTERIOR_PALETTE.beamWood, 'hall', false);
  }
  addShell(-H_W, H_W, H_H - 0.28, H_H, -3.05, -2.85, INTERIOR_PALETTE.beamWood, 'hall', false);

  // Stair 1: Hall (y = 0) -> Upper East Landing (y = 4.8), along north wall z = -4.95..-3.05
  // Run = 7.8 m, rise = 4.8 m -> slope = 31.6 deg <= 33 deg
  addStairFlightX(-4.2, 3.6, 0, F2_Y, -4.95, -3.05, 'hall');

  // ============================================================================
  // 2. SECOND FLOOR SLAB (y = 4.5..4.8) WITH STAIR 1 CUTOUT (x: -4.2..3.6, z: -5..-3)
  // ============================================================================
  // Main southern floor slab (Study, Bedroom, and 2F corridor walkway z = -3..-1)
  addShell(-H_W - WALL_T, 0, H_H, F2_Y, -3.0, H_D + WALL_T, INTERIOR_PALETTE.woodFloor, 'study');
  addShell(0, H_W + WALL_T, H_H, F2_Y, -3.0, H_D + WALL_T, INTERIOR_PALETTE.woodFloor, 'bedroom');
  // West 2F landing (for Stair 2 approach)
  addShell(-H_W - WALL_T, -4.2, H_H, F2_Y, -H_D - WALL_T, -3.0, INTERIOR_PALETTE.woodFloor, 'study');
  // East 2F landing (top of Stair 1)
  addShell(3.6, H_W + WALL_T, H_H, F2_Y, -H_D - WALL_T, -3.0, INTERIOR_PALETTE.woodFloor, 'bedroom');

  // Balustrade along Stair 1 opening on 2F corridor (z = -3.0, x = -4.2..3.6)
  addShell(-4.2, 3.6, F2_Y + 0.92, F2_Y + 1.04, -3.08, -2.94, INTERIOR_PALETTE.railingWood, 'hall', false);
  for (let x = -4.0; x <= 3.5; x += 0.95) {
    addShell(x - 0.04, x + 0.04, F2_Y, F2_Y + 0.94, -3.05, -2.97, INTERIOR_PALETTE.railingWood, 'hall', false);
  }
  // Guard collider along the 2F stairwell edge so player cannot step off into the hall
  addCollider(-4.2, 3.6, F2_Y, F2_Y + 1.2, -3.1, -2.92);

  // ============================================================================
  // 3. SECOND FLOOR WALLS — STUDY (x: -7..0, z: -1..5) & BEDROOM (x: 0..7, z: -1..5)
  // ============================================================================
  // Exterior South wall (z = 5..5.3)
  addWallAlongX(-H_W - WALL_T, 0, F2_Y, F2_TOP, H_D, H_D + WALL_T, [
    { from: -5.2, to: -2.0, y0: F2_Y + 0.95, y1: F2_Y + 2.85, kind: 'window' },
  ], INTERIOR_PALETTE.plasterStudy, 'study');
  addWallAlongX(0, H_W + WALL_T, F2_Y, F2_TOP, H_D, H_D + WALL_T, [
    { from: 2.0, to: 5.2, y0: F2_Y + 0.95, y1: F2_Y + 2.85, kind: 'window' },
  ], INTERIOR_PALETTE.plasterBedroom, 'bedroom');

  // Exterior West wall (Study side, x = -7.3..-7)
  addWallAlongZ(-H_W - WALL_T, -H_W, F2_Y, F2_TOP, -H_D, H_D, [
    { from: 0.6, to: 3.4, y0: F2_Y + 0.95, y1: F2_Y + 2.85, kind: 'window' },
  ], INTERIOR_PALETTE.plasterStudy, 'study');

  // Exterior East wall (Bedroom side, x = 7..7.3)
  addWallAlongZ(H_W, H_W + WALL_T, F2_Y, F2_TOP, -H_D, H_D, [
    { from: 0.6, to: 3.4, y0: F2_Y + 0.95, y1: F2_Y + 2.85, kind: 'window' },
  ], INTERIOR_PALETTE.plasterBedroom, 'bedroom');

  // Exterior North wall (Corridor & Stair 2 side, z = -5.3..-5)
  addWallAlongX(-H_W - WALL_T, H_W + WALL_T, F2_Y, F2_TOP, -H_D - WALL_T, -H_D, [
    { from: -2.0, to: 2.0, y0: F2_Y + 1.1, y1: F2_Y + 2.9, kind: 'window' },
  ], INTERIOR_PALETTE.plasterStudy, 'study');

  // Interior partition wall between Study and Bedroom (x = -0.12..0.12, z = -1..5)
  addShell(-INNER_WALL_T / 2, INNER_WALL_T / 2, F2_Y, F2_TOP, -1.0, H_D, INTERIOR_PALETTE.plasterStudy, 'study');

  // Interior corridor wall (z = -1.12..-0.88) with doorways to Study (x = -3.5) and Bedroom (x = +3.5)
  addWallAlongX(-H_W, 0, F2_Y, F2_TOP, -1.12, -0.88, [
    { from: -4.3, to: -2.7, y0: F2_Y, y1: F2_Y + 2.55, kind: 'door' },
  ], INTERIOR_PALETTE.plasterStudy, 'study');
  addWallAlongX(0, H_W, F2_Y, F2_TOP, -1.12, -0.88, [
    { from: 2.7, to: 4.3, y0: F2_Y, y1: F2_Y + 2.55, kind: 'door' },
  ], INTERIOR_PALETTE.plasterBedroom, 'bedroom');

  // Stair 2: 2F West Landing (y = 4.8) -> Roof Terrace Stairhead (y = 9.0), z = -4.95..-3.05
  // Run = 6.8 m, rise = 4.2 m -> slope = 31.7 deg <= 33 deg
  addStairFlightX(-4.4, 2.4, F2_Y, TER_Y, -4.95, -3.05, 'terrace');

  // ============================================================================
  // 4. ROOF SLAB (y = 8.4..9.0) WITH STAIR 2 CUTOUT (x: -4.4..2.4, z: -5..-3)
  // ============================================================================
  // Main roof / terrace deck slab
  addShell(-H_W - WALL_T, H_W + WALL_T, F2_TOP, TER_Y, -3.0, H_D + WALL_T, INTERIOR_PALETTE.terraceDeck, 'terrace');
  // West cap west of Stair 2 cutout
  addShell(-H_W - WALL_T, -4.4, F2_TOP, TER_Y, -H_D - WALL_T, -3.0, INTERIOR_PALETTE.ceilingWood, 'terrace');
  // East stairhead landing slab (top of Stair 2, x = 2.4..7.3, z = -5.3..-3.0)
  addShell(2.4, H_W + WALL_T, F2_TOP, TER_Y, -H_D - WALL_T, -3.0, INTERIOR_PALETTE.terraceDeck, 'terrace');

  // ============================================================================
  // 5. ROOF TERRACE (x: -2..6, z: -3..3, width 8 x depth 6, floorY = 9.0)
  // ============================================================================
  const TX0 = -2.0;
  const TX1 = TX0 + INTERIOR.terrace.width; // 6.0
  const TZ0 = -3.0;
  const TZ1 = TZ0 + INTERIOR.terrace.depth; // 3.0
  const GUARD_TOP = TER_Y + 3.0; // 3 m tall guard collider so a jumping player cannot escape

  const addTerraceRailingX = (x0: number, x1: number, z: number) => {
    // Top rail & mid rail & bottom curb
    addShell(x0, x1, TER_Y + RAIL_H - 0.08, TER_Y + RAIL_H, z - 0.06, z + 0.06, INTERIOR_PALETTE.railingWood, 'terrace', false);
    addShell(x0, x1, TER_Y + RAIL_H * 0.5, TER_Y + RAIL_H * 0.5 + 0.06, z - 0.04, z + 0.04, INTERIOR_PALETTE.railingWood, 'terrace', false);
    addShell(x0, x1, TER_Y, TER_Y + 0.12, z - 0.08, z + 0.08, INTERIOR_PALETTE.beamWood, 'terrace', false);
    const posts = Math.max(2, Math.round((x1 - x0) / 1.0));
    for (let i = 0; i <= posts; i++) {
      const px = x0 + ((x1 - x0) * i) / posts;
      addShell(px - 0.05, px + 0.05, TER_Y, TER_Y + RAIL_H, z - 0.05, z + 0.05, INTERIOR_PALETTE.railingWood, 'terrace', false);
    }
    addCollider(x0, x1, TER_Y, GUARD_TOP, z - 0.12, z + 0.12);
  };

  const addTerraceRailingZ = (x: number, z0: number, z1: number) => {
    addShell(x - 0.06, x + 0.06, TER_Y + RAIL_H - 0.08, TER_Y + RAIL_H, z0, z1, INTERIOR_PALETTE.railingWood, 'terrace', false);
    addShell(x - 0.04, x + 0.04, TER_Y + RAIL_H * 0.5, TER_Y + RAIL_H * 0.5 + 0.06, z0, z1, INTERIOR_PALETTE.railingWood, 'terrace', false);
    addShell(x - 0.08, x + 0.08, TER_Y, TER_Y + 0.12, z0, z1, INTERIOR_PALETTE.beamWood, 'terrace', false);
    const posts = Math.max(2, Math.round((z1 - z0) / 1.0));
    for (let i = 0; i <= posts; i++) {
      const pz = z0 + ((z1 - z0) * i) / posts;
      addShell(x - 0.05, x + 0.05, TER_Y, TER_Y + RAIL_H, pz - 0.05, pz + 0.05, INTERIOR_PALETTE.railingWood, 'terrace', false);
    }
    addCollider(x - 0.12, x + 0.12, TER_Y, GUARD_TOP, z0, z1);
  };

  // Perimeter railings on all 4 sides of the terrace (with stairhead entry opening at x = 2.6..5.4, z = -3)
  addTerraceRailingZ(TX0, TZ0, TZ1); // West
  addTerraceRailingX(TX0, TX1, TZ1); // South
  addTerraceRailingZ(TX1, TZ0, TZ1); // East
  addTerraceRailingX(TX0, 2.6, TZ0); // North (west of stairhead entry)
  addTerraceRailingX(5.4, TX1, TZ0); // North (east of stairhead entry)

  // Stairhead penthouse enclosing Stair 2 and its landing (z = -5.3..-3.0, x = -4.6..5.7)
  const PH_TOP = TER_Y + 2.9; // 11.9 (headroom 2.9 m >= 2.3 m)
  addWallAlongX(-4.6, 5.7, F2_TOP, PH_TOP, -H_D - WALL_T, -H_D, [
    { from: 3.1, to: 4.9, y0: TER_Y + 0.9, y1: TER_Y + 2.2, kind: 'window' },
  ], INTERIOR_PALETTE.plasterHall, 'exterior');
  addShell(5.4, 5.7, TER_Y, PH_TOP, -H_D, TZ0, INTERIOR_PALETTE.plasterHall, 'exterior');
  addShell(-4.6, -4.3, F2_TOP, PH_TOP, -H_D, TZ0, INTERIOR_PALETTE.plasterHall, 'exterior');
  // South wall of stairwell shaft west of terrace railing
  addShell(-4.6, TX0, F2_TOP, PH_TOP, TZ0 - WALL_T, TZ0, INTERIOR_PALETTE.plasterHall, 'exterior');
  // Stairhead header beam above terrace archway + pitched slate roof over penthouse
  addShell(2.4, 5.7, PH_TOP - 0.35, PH_TOP, TZ0 - 0.25, TZ0 + 0.05, INTERIOR_PALETTE.beamWood, 'exterior');
  addShell(-4.9, 6.0, PH_TOP, PH_TOP + 0.35, -H_D - 0.5, TZ0 + 0.2, INTERIOR_PALETTE.slateRoof, 'exterior', false);
  addShell(-4.6, 5.7, PH_TOP + 0.35, PH_TOP + 0.85, -H_D - 0.1, TZ0 - 0.2, INTERIOR_PALETTE.slateRoof, 'exterior', false);

  // ============================================================================
  // 6. EXTERIOR ROOFSCAPE (ROOFS, CHIMNEY, TURRET) VISIBLE FROM TERRACE
  // ============================================================================
  // West wing stepped pitched slate roof (x = -7.4..-2.1, z = -3.0..5.4)
  addShell(-7.4, -2.1, TER_Y, TER_Y + 0.6, -3.0, 5.4, INTERIOR_PALETTE.slateRoof, 'exterior', false);
  addShell(-6.8, -2.7, TER_Y + 0.6, TER_Y + 1.3, -2.4, 4.8, INTERIOR_PALETTE.slateRoof, 'exterior', false);
  addShell(-6.0, -3.5, TER_Y + 1.3, TER_Y + 2.0, -1.8, 4.2, INTERIOR_PALETTE.slateRoof, 'exterior', false);
  // Roof eaves along south & east overhang outside the terrace railings
  addShell(-2.1, 7.4, TER_Y - 0.3, TER_Y + 0.35, TZ1 + 0.12, 5.5, INTERIOR_PALETTE.slateRoof, 'exterior', false);
  addShell(-1.6, 6.8, TER_Y + 0.35, TER_Y + 0.8, TZ1 + 0.7, 4.9, INTERIOR_PALETTE.slateRoof, 'exterior', false);
  addShell(TX1 + 0.12, 7.5, TER_Y - 0.3, TER_Y + 0.45, -5.4, 5.4, INTERIOR_PALETTE.slateRoof, 'exterior', false);

  // Tall brick chimney above the hall fireplace (-X side)
  addShell(-7.3, -6.2, TER_Y + 0.4, TER_Y + 4.4, 0.3, 1.7, INTERIOR_PALETTE.brickChimney, 'exterior', false);
  addShell(-7.45, -6.05, TER_Y + 4.4, TER_Y + 4.65, 0.15, 1.85, INTERIOR_PALETTE.stoneFloor, 'exterior', false);
  addShell(-7.0, -6.5, TER_Y + 4.65, TER_Y + 5.1, 0.75, 1.25, INTERIOR_PALETTE.brickChimney, 'exterior', false);

  // Corner watch turret on the southwest roof corner
  addShell(-7.3, -5.3, TER_Y + 0.4, TER_Y + 3.2, 3.3, 5.3, INTERIOR_PALETTE.turretWall, 'exterior', false);
  addShell(-7.55, -5.05, TER_Y + 3.2, TER_Y + 3.6, 3.05, 5.55, INTERIOR_PALETTE.slateRoof, 'exterior', false);
  addShell(-7.15, -5.45, TER_Y + 3.6, TER_Y + 4.3, 3.45, 5.15, INTERIOR_PALETTE.slateRoof, 'exterior', false);
  addShell(-6.75, -5.85, TER_Y + 4.3, TER_Y + 5.1, 3.85, 4.75, INTERIOR_PALETTE.slateRoof, 'exterior', false);
  addShell(-6.45, -6.15, TER_Y + 5.1, TER_Y + 5.7, 4.15, 4.45, INTERIOR_PALETTE.copperCap, 'exterior', false);

  // Small copper cupola on the northeast roof corner
  addShell(5.9, 7.2, TER_Y + 0.4, TER_Y + 2.4, -5.1, -3.8, INTERIOR_PALETTE.turretWall, 'exterior', false);
  addShell(5.75, 7.35, TER_Y + 2.4, TER_Y + 3.0, -5.25, -3.65, INTERIOR_PALETTE.copperCap, 'exterior', false);
  addShell(6.15, 6.95, TER_Y + 3.0, TER_Y + 3.7, -4.85, -4.05, INTERIOR_PALETTE.copperCap, 'exterior', false);

  // ============================================================================
  // 7. ROOM METADATA & WALKABLE PATHS
  // ============================================================================
  const rooms: Layout['rooms'] = {
    hall: { center: [0, 0, 0], floorY: 0 },
    study: { center: [-3.5, F2_Y, 2.0], floorY: F2_Y },
    bedroom: { center: [3.5, F2_Y, 2.0], floorY: F2_Y },
    terrace: { center: [2.0, TER_Y, 0.0], floorY: TER_Y },
  };

  const frontSpawn: [number, number, number] = [0, 0, H_D - 1.5]; // [0, 0, 3.5]

  const upToUpperLanding: Array<[number, number, number]> = [
    frontSpawn,
    [0, 0, -1.5],
    [-5.6, 0, -1.5],
    [-5.6, 0, -4.0],
    [4.6, F2_Y, -4.0],
    [4.6, F2_Y, -2.0],
  ];

  const paths: Layout['paths'] = {
    hall: [frontSpawn, [0, 0, 0]],
    bedroom: [...upToUpperLanding, [3.5, F2_Y, -2.0], [3.5, F2_Y, 2.0]],
    study: [...upToUpperLanding, [-3.5, F2_Y, -2.0], [-3.5, F2_Y, 2.0]],
    terrace: [
      ...upToUpperLanding,
      [-5.6, F2_Y, -2.0],
      [-5.6, F2_Y, -4.0],
      [4.0, TER_Y, -4.0],
      [4.0, TER_Y, 0.0],
      [2.0, TER_Y, 0.0],
    ],
  };

  return {
    shell,
    colliders,
    rooms,
    paths,
    frontDoor: { position: [0, 0, H_D], yaw: 0 },
    magicDoor: { position: [H_W + WALL_T, 0, magicDoorZ], rotY: Math.PI / 2 },
    windows,
  };
}
