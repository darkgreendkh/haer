import * as THREE from 'three';
import type { Interactable } from '../../interact/Interactable';
import { Swing } from '../../interact/behaviours';
import type { PieceCollector } from '../../render/meshUtil';
import type { Box } from '../interior/layout';

/** Small building blocks shared by the worlds' props modules. */

/** Smoothstep of t clamped to 0..1. */
export const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** One prop: its scene object, interactables, colliders and per-frame update. */
export interface PropPart {
  object: THREE.Object3D;
  interactables: Interactable[];
  colliders?: Box[];
  update?(dt: number, elapsed: number): void;
}

const ICO = new THREE.IcosahedronGeometry(1, 0);

/** A fresh low-poly icosahedron of radius r (a stone, a tuft, a leaf), cloned from one template polyhedron. */
export const ico = (r: number): THREE.BufferGeometry => ICO.clone().scale(r, r, r);

/** A cylinder piece from a to b (radius r0 at a, r1 at b). */
export function stick(c: PieceCollector, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, color: number, segs = 6): void {
  const d = b.clone().sub(a);
  const len = d.length();
  const geo = new THREE.CylinderGeometry(r1, r0, len, segs);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
  const m = a.clone().add(b).multiplyScalar(0.5);
  c.add(geo, color, m.x, m.y, m.z, e.y, e.x, e.z);
}

/** A pendulum swung by presses that never winds up however fast they come. */
export interface CappedSwing {
  /** Current swing angle (rad). */
  readonly angle: number;
  /** Swings it by `kick` rad (times `sign`), unless it still swings that much or was already kicked this frame. */
  kick(): void;
  update(dt: number): void;
}

/**
 * A damped pendulum (`hz`, `damping` as Swing) kicked by presses: a press adds a swing of `kick` rad in the direction
 * of `sign`, ignored while the amplitude (from the angle and its rate) is already a full kick or it was kicked since
 * the last update, so mashing E keeps it bounded.
 */
export function cappedSwing(hz: number, damping: number, kick: number, sign = 1): CappedSwing {
  const swing = new Swing(hz, damping);
  const omega = 2 * Math.PI * hz;
  let prev = 0;
  let speed = 0;
  let kicked = false;
  return {
    get angle() {
      return swing.angle;
    },
    kick() {
      if (kicked || Math.hypot(swing.angle, speed / omega) >= kick) return;
      swing.kick(sign * kick * omega);
      kicked = true;
    },
    update(dt) {
      swing.update(dt);
      speed = dt > 0 ? (swing.angle - prev) / dt : 0;
      prev = swing.angle;
      kicked = false;
    },
  };
}
