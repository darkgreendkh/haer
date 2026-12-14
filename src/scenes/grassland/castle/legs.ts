import * as THREE from 'three';
import { CASTLE } from '../../../config';

const _d = new THREE.Vector3();
const _perp = new THREE.Vector3();
const _alt = new THREE.Vector3();

/**
 * Two-bone IK. Writes and returns the knee position. Out of reach: the leg straightens toward foot.
 * Too close: the knee is pushed out along bendHint (minimum-bend pose). bendHint picks the bulge side.
 */
export function solveTwoBone(hip: THREE.Vector3, foot: THREE.Vector3, l1: number, l2: number,
  bendHint: THREE.Vector3, outKnee: THREE.Vector3): THREE.Vector3 {
  _d.subVectors(foot, hip);
  const rawDist = _d.length();
  if (rawDist > 1e-9) _d.multiplyScalar(1 / rawDist); else _d.set(0, -1, 0);
  const maxReach = l1 + l2;
  if (rawDist >= maxReach) return outKnee.copy(hip).addScaledVector(_d, l1);
  const dist = Math.max(rawDist, Math.abs(l1 - l2), 1e-3);
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // bend direction: hint with its component along the leg removed
  _perp.copy(bendHint).addScaledVector(_d, -bendHint.dot(_d));
  if (_perp.lengthSq() < 1e-12) {
    _alt.set(1, 0, 0);
    if (Math.abs(_d.x) > 0.9) _alt.set(0, 0, 1);
    _perp.copy(_alt).addScaledVector(_d, -_alt.dot(_d));
  }
  _perp.normalize();
  return outKnee.copy(hip).addScaledVector(_d, a).addScaledVector(_perp, h);
}

/** hip: world hip joint; rest: world rest foothold (only x/z used). */
export interface LegFrame { hip: THREE.Vector3; rest: THREE.Vector3 }

/** Swing offsets per leg index (0 LF, 1 RF, 2 LH, 3 RH): order LF -> RH -> RF -> LH. */
const OFFSETS = [0, 0.5, 0.75, 0.25];

/**
 * Four-legged wave gait. Call update() every frame with the hull's current hips/rests and the metres walked.
 * Contract: the consumer must NOT yaw the castle in place with distance = 0 (planted feet would be left
 * behind and drift out of reach); turning must happen while walking (distance > 0).
 * Frozen-target rule: a swinging leg's landing spot tracks rest + stride/2 while walking. If walking stops
 * mid-swing, that leg's target is frozen and the settle finishes the swing to the frozen spot (not the
 * current rest), so the path stays continuous; if walking resumes first, the frozen target is kept until that
 * swing lands. No new swing starts while stopped, so the other legs stay planted.
 */
export class Gait {
  readonly feet: THREE.Vector3[];
  private phase = 0;
  private readonly swinging: boolean[] = [false, false, false, false];
  private readonly progress = [0, 0, 0, 0];
  private readonly start: THREE.Vector3[];
  private readonly prevRest: THREE.Vector3[];
  private readonly target = [0, 1, 2, 3].map(() => new THREE.Vector3());
  private readonly frozen = [false, false, false, false];
  private wasWalking = false;

  constructor(private readonly groundAt: (x: number, z: number) => number, initial: LegFrame[]) {
    this.feet = initial.map((l) => new THREE.Vector3(l.rest.x, groundAt(l.rest.x, l.rest.z), l.rest.z));
    this.start = this.feet.map((f) => f.clone());
    this.prevRest = initial.map((l) => l.rest.clone());
  }

  swingProgress(i: number): number { return this.swinging[i] ? this.progress[i] : 0; }

  /** True while leg i is inside its swing window (including the exact start, progress 0). */
  isSwinging(i: number): boolean { return this.swinging[i]; }

  get allPlanted(): boolean { return !this.swinging.some(Boolean); }

  update(dt: number, distance: number, legs: LegFrame[]): void {
    const walking = distance > 0;
    if (walking) this.phase += distance / CASTLE.stride;
    else if (!this.allPlanted) this.phase += dt * CASTLE.swingFraction / CASTLE.settleTime;
    this.phase -= Math.floor(this.phase); // wrap: keeps precision on long walks

    for (let i = 0; i < 4; i++) {
      const rest = legs[i].rest;
      const foot = this.feet[i];
      // only evaluate swing windows while the gait is running (or finishing a swing)
      if (walking || this.swinging[i]) {
        let frac = this.phase - OFFSETS[i];
        frac -= Math.floor(frac);
        const inSwing = frac < CASTLE.swingFraction;
        // Target tracks rest + stride/2 while walking. Stopping mid-swing freezes it for that swing.
        if (this.swinging[i] && !walking) this.frozen[i] = true;
        if (!this.frozen[i]) this.computeTarget(i, rest, walking);
        const target = this.target[i];
        if (inSwing) {
          const sNow = frac / CASTLE.swingFraction;
          if (!this.swinging[i]) {
            this.swinging[i] = true; this.start[i].copy(foot);
            if (!this.wasWalking && sNow > 0) {
              // resumed from standstill inside a window: re-base so the foot does not jump this frame
              this.start[i].x = (foot.x - sNow * target.x) / (1 - sNow);
              this.start[i].z = (foot.z - sNow * target.z) / (1 - sNow);
            }
          }
          this.placeSwing(i, sNow);
        } else if (this.swinging[i]) {
          this.placeSwing(i, 1); // finish the swing exactly at the landing spot, on the ground
          this.swinging[i] = false; this.frozen[i] = false; this.progress[i] = 0;
        }
      }
      this.prevRest[i].copy(rest);
    }
    this.wasWalking = walking;
  }

  private placeSwing(i: number, s: number): void {
    const foot = this.feet[i];
    this.progress[i] = s;
    foot.lerpVectors(this.start[i], this.target[i], s);
    foot.y = this.groundAt(foot.x, foot.z) + CASTLE.swingHeight * Math.sin(Math.PI * s);
  }

  /** Landing spot: rest, pushed stride/2 ahead along this frame's rest displacement (none when not walking). */
  private computeTarget(i: number, rest: THREE.Vector3, walking: boolean): void {
    const t = this.target[i];
    t.set(rest.x, 0, rest.z);
    if (walking) {
      const dx = rest.x - this.prevRest[i].x, dz = rest.z - this.prevRest[i].z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-9) { t.x += dx / len * CASTLE.stride / 2; t.z += dz / len * CASTLE.stride / 2; }
    }
  }
}
