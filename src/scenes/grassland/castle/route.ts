import * as THREE from 'three';
import { CASTLE } from '../../../config';

export interface Route {
  /** Total arc length of the closed curve (metres). */
  readonly length: number;
  /** Point at arc length s (wrapped modulo length, negatives too); y is always 0. */
  pointAt(s: number, out?: THREE.Vector3): THREE.Vector3;
  /** Yaw along the direction of travel (yaw 0 faces -Z, increasing yaw turns left). */
  yawAt(s: number): number;
  /**
   * Approximate horizontal distance to the curve in O(1). With `cutoff`, a cheap lower bound is tested first and,
   * if it already reaches the cutoff, a value >= cutoff (not the exact distance) is returned.
   */
  distanceTo(x: number, z: number, cutoff?: number): number;
}

const SEGMENTS = 1024;
const SUBSTEPS = 16;
const NEWTON_STEPS = 2;
const COARSE = 12;

/** Ellipse (cx + rx sin t, cz + rz cos t), arc-length parameterised through a 1024-segment lookup table. */
export function createRoute(cfg: typeof CASTLE.route = CASTLE.route): Route {
  const { centerX: cx, centerZ: cz, radiusX: rx, radiusZ: rz } = cfg;
  const tTable = new Float64Array(SEGMENTS + 1);
  const sTable = new Float64Array(SEGMENTS + 1);
  // True arc length per table segment, integrated with SUBSTEPS chords each so table s matches real arc length.
  let px = cx;
  let pz = cz + rz;
  for (let i = 1; i <= SEGMENTS; i++) {
    tTable[i] = (i / SEGMENTS) * Math.PI * 2;
    let seg = 0;
    for (let k = 1; k <= SUBSTEPS; k++) {
      const t = ((i - 1 + k / SUBSTEPS) / SEGMENTS) * Math.PI * 2;
      const x = cx + rx * Math.sin(t);
      const z = cz + rz * Math.cos(t);
      seg += Math.hypot(x - px, z - pz);
      px = x;
      pz = z;
    }
    sTable[i] = sTable[i - 1] + seg;
  }
  const length = sTable[SEGMENTS];

  const coarseSin = new Float64Array(COARSE);
  const coarseCos = new Float64Array(COARSE);
  for (let i = 0; i < COARSE; i++) {
    coarseSin[i] = Math.sin((i / COARSE) * Math.PI * 2);
    coarseCos[i] = Math.cos((i / COARSE) * Math.PI * 2);
  }
  const minRadius = Math.min(rx, rz);
  const speed = (t: number): number => Math.hypot(rx * Math.cos(t), rz * Math.sin(t));

  /** Curve parameter t for arc length s (already wrapped into [0, length)). */
  const tAt = (s: number): number => {
    let lo = 0;
    let hi = SEGMENTS;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (sTable[mid] <= s) lo = mid;
      else hi = mid;
    }
    // Cubic Hermite in t(s), using dt/ds = 1 / speed at both ends, so equal s steps stay equal in space.
    const h = sTable[hi] - sTable[lo];
    const f = (s - sTable[lo]) / h;
    const m0 = h / speed(tTable[lo]);
    const m1 = h / speed(tTable[hi]);
    const f2 = f * f;
    const f3 = f2 * f;
    return (
      (2 * f3 - 3 * f2 + 1) * tTable[lo] + (f3 - 2 * f2 + f) * m0 + (-2 * f3 + 3 * f2) * tTable[hi] + (f3 - f2) * m1
    );
  };
  const wrap = (s: number): number => ((s % length) + length) % length;

  return {
    length,
    pointAt(s, out = new THREE.Vector3()) {
      const t = tAt(wrap(s));
      return out.set(cx + rx * Math.sin(t), 0, cz + rz * Math.cos(t));
    },
    yawAt(s) {
      const t = tAt(wrap(s));
      const dx = rx * Math.cos(t);
      const dz = -rz * Math.sin(t);
      return Math.atan2(-dx, -dz);
    },
    distanceTo(x, z, cutoff) {
      // Coarse scan of COARSE parameters picks the best start (avoids far-side saddles inside the ellipse),
      // then Newton steps on the squared distance refine it. A fixed amount of work, so O(1).
      const dx0 = x - cx;
      const dz0 = z - cz;
      if (cutoff !== undefined) {
        // |q - 1| * min(rx, rz) lower-bounds the true distance, where q is the elliptical radius.
        const bound = Math.abs(Math.hypot(dx0 / rx, dz0 / rz) - 1) * minRadius;
        if (bound >= cutoff) return bound;
      }
      let bi = 0;
      let best = Infinity;
      for (let i = 0; i < COARSE; i++) {
        const d2 = (dx0 - rx * coarseSin[i]) ** 2 + (dz0 - rz * coarseCos[i]) ** 2;
        if (d2 < best) {
          best = d2;
          bi = i;
        }
      }
      const coarse = Math.sqrt(best);
      let t = (bi / COARSE) * Math.PI * 2;
      for (let k = 0; k < NEWTON_STEPS; k++) {
        const sn = Math.sin(t);
        const cs = Math.cos(t);
        const ex = dx0 - rx * sn;
        const ez = dz0 - rz * cs;
        const tx = rx * cs;
        const tz = -rz * sn;
        const g = -(ex * tx + ez * tz); // d/dt of half the squared distance
        const gp = tx * tx + tz * tz + (ex * rx * sn + ez * rz * cs); // second derivative
        if (gp <= 1e-6) break; // inside the evolute: curvature term dominates, keep the estimate
        t -= g / gp;
      }
      return Math.min(coarse, Math.hypot(dx0 - rx * Math.sin(t), dz0 - rz * Math.cos(t)));
    },
  };
}

export const castleRoute: Route = createRoute(CASTLE.route);
