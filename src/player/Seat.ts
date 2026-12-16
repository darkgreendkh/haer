import * as THREE from 'three';
import type { Interactable } from '../interact/Interactable';
import { PieceCollector } from '../render/meshUtil';
import type { Box } from '../scenes/interior/layout';

/** Default seated eye height above the seat surface (~0.46 m bench + 0.72 m torso = ~1.18 m eye). */
export const DEFAULT_SEAT_EYE_OFFSET = 0.72;

export interface SeatSpec {
  readonly id: string;
  /** World-space point on top of the seat where the player sits. */
  readonly position: THREE.Vector3;
  /** Facing yaw when seated (yaw 0 faces -Z; increasing yaw turns left). */
  readonly yaw: number;
  /** Gentle initial pitch (rad), defaults to 0. */
  readonly pitch?: number;
  /** Walkable feet position where the player stands up. */
  readonly standPosition: THREE.Vector3;
  /** Eye height above `position` (metres). Defaults to DEFAULT_SEAT_EYE_OFFSET. */
  readonly eyeOffset?: number;
}

export interface WoodenBenchOptions {
  name: string;
  x: number;
  y: number;
  z: number;
  /** Facing yaw (yaw 0 faces -Z, backrest at +Z; Math.PI/2 faces -X, backrest at +X). */
  yaw: number;
  length?: number;
  depth?: number;
  seatHeight?: number;
  backrest?: boolean;
  woodColor?: number;
  legColor?: number;
  outlineColor?: number;
}

/**
 * Builds a single-mesh wooden bench (1 draw call, owning its own material + outline) aligned so that local -Z
 * is the facing direction and local +Z holds the optional backrest. Returns both the positioned mesh and its collider.
 */
export function buildWoodenBench(opts: WoodenBenchOptions): { mesh: THREE.Mesh; collider: Box } {
  const length = opts.length ?? 1.6;
  const depth = opts.depth ?? 0.46;
  const seatH = opts.seatHeight ?? 0.46;
  const backrest = opts.backrest ?? true;
  const wood = opts.woodColor ?? 0x875f3e;
  const leg = opts.legColor ?? 0x573b24;
  const outline = opts.outlineColor ?? 0x3b281a;

  const c = new PieceCollector();
  // Seat plank
  c.box(length, 0.07, depth, wood, 0, seatH, 0);
  // Two leg supports inset from the ends
  const legInset = Math.max(0.18, length * 0.4);
  for (const sx of [-1, 1]) {
    c.box(0.09, seatH - 0.02, depth * 0.88, leg, sx * legInset, (seatH - 0.02) / 2, 0);
  }
  if (backrest) {
    const backZ = depth * 0.46;
    c.box(length, 0.34, 0.06, wood, 0, seatH + 0.28, backZ, 0, -0.1);
    for (const sx of [-1, 1]) {
      c.box(0.07, 0.42, 0.06, leg, sx * legInset, seatH + 0.2, backZ);
    }
  }

  const mesh = c.build(opts.name, outline);
  mesh.position.set(opts.x, opts.y, opts.z);
  mesh.rotation.y = opts.yaw;

  const colliderH = backrest ? seatH + 0.44 : seatH + 0.06;
  const collider: Box = {
    center: [opts.x, opts.y + colliderH / 2, opts.z],
    size: [length + 0.06, colliderH, depth + 0.06],
    rotY: opts.yaw,
  };
  return { mesh, collider };
}

/**
 * Helper to create a "坐一会儿" seat interactable (W4) for a bench or overlook spot.
 * Computes the stand-up position `standDist` metres in front of the seat along its facing direction.
 */
export function createSeat(opts: {
  id: string;
  object: THREE.Object3D;
  seatPos: THREE.Vector3;
  yaw: number;
  pitch?: number;
  standPos?: THREE.Vector3;
  standDist?: number;
  eyeOffset?: number;
  reach?: number;
  onSit?: (seat: SeatSpec) => void;
  isSitting?: () => boolean;
}): Interactable {
  const standDist = opts.standDist ?? 0.95;
  const standPosition = opts.standPos
    ? opts.standPos.clone()
    : new THREE.Vector3(
        opts.seatPos.x - Math.sin(opts.yaw) * standDist,
        opts.seatPos.y - 0.46,
        opts.seatPos.z - Math.cos(opts.yaw) * standDist,
      );

  const spec: SeatSpec = {
    id: opts.id,
    position: opts.seatPos.clone(),
    yaw: opts.yaw,
    pitch: opts.pitch ?? 0,
    standPosition,
    eyeOffset: opts.eyeOffset ?? DEFAULT_SEAT_EYE_OFFSET,
  };

  return {
    object: opts.object,
    reach: opts.reach,
    prompt: () => (opts.isSitting?.() ? null : '坐一会儿'),
    interact: () => {
      if (opts.isSitting?.()) return;
      opts.onSit?.(spec);
    },
  };
}
