import type * as THREE from 'three';
import type { Surface } from './sfxLibrary';

/** Steps per second at walking and running pace (config PLAYER walkSpeed 4, runSpeed 7). */
const WALK = { speed: 4, rate: 1.9 };
const RUN = { speed: 7, rate: 2.6 };
/** Below this horizontal speed (m/s) the player is standing. */
const MIN_SPEED = 0.6;
/** Above this the position jumped (teleport, portal swap): not walking. */
const MAX_SPEED = 15;
/** Airborne at least this long before touching down counts as a landing. */
const MIN_AIR = 0.3;
/** Seconds of smoothing on the measured speed, so an uneven frame never reads as stopping. */
const SPEED_SMOOTHING = 0.12;

/**
 * Decides when a footstep falls from how the player moves: a step cadence that follows speed while on the ground,
 * a heavier step on landing from a jump or fall, nothing while standing still, in the air, or on a teleport.
 */
export class Footsteps {
  private readonly last = { x: 0, z: 0, has: false };
  private phase = 0.5;
  private air = 0;
  private speed = 0;

  constructor(private readonly onStep: (weight: number) => void) {}

  update(dt: number, feet: THREE.Vector3Like, grounded: boolean): void {
    if (dt <= 0) return;
    const dx = this.last.has ? feet.x - this.last.x : 0;
    const dz = this.last.has ? feet.z - this.last.z : 0;
    this.last.x = feet.x;
    this.last.z = feet.z;
    this.last.has = true;
    const raw = Math.hypot(dx, dz) / dt;
    if (raw > MAX_SPEED) {
      this.speed = 0;
      return;
    }
    this.speed += (raw - this.speed) * (1 - Math.exp(-dt / SPEED_SMOOTHING));
    const speed = this.speed;

    if (!grounded) {
      this.air += dt;
      return;
    }
    if (this.air >= MIN_AIR) {
      this.onStep(1.6);
      this.phase = 0;
    }
    this.air = 0;

    if (speed < MIN_SPEED) {
      // Standing: the next step comes half a stride after setting off.
      this.phase = Math.min(this.phase, 0.5);
      return;
    }
    const u = Math.min(1, Math.max(0, (speed - WALK.speed) / (RUN.speed - WALK.speed)));
    const rate = (WALK.rate + (RUN.rate - WALK.rate) * u) * Math.min(1, speed / WALK.speed + 0.25);
    this.phase += dt * rate;
    if (this.phase >= 1) {
      this.phase -= 1;
      this.onStep(1);
    }
  }

  /** Forget the last position (scene change, teleport) so the jump is not taken for movement. */
  reset(): void {
    this.last.has = false;
    this.air = 0;
    this.speed = 0;
  }
}

/** A scene's ground: what is underfoot at a point, or null for silent footsteps. */
export type SurfaceAt = (p: THREE.Vector3Like) => Surface | null;
