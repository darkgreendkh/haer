import { PLAYER } from '../config';
import { activeComfort } from '../core/settings';

export interface MoveInput {
  forward: number;
  right: number;
  run: boolean;
  jump: boolean;
}

/** yaw 0 faces -Z; increasing yaw turns left. Returns world-space horizontal velocity. */
export function desiredHorizontalVelocity(input: MoveInput, yaw: number): { x: number; z: number } {
  const len = Math.hypot(input.forward, input.right);
  if (len === 0) return { x: 0, z: 0 };
  const speed = input.run ? PLAYER.runSpeed : activeComfort.walkSpeed;
  const f = input.forward / len;
  const r = input.right / len;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return {
    x: (-sin * f + cos * r) * speed,
    z: (-cos * f - sin * r) * speed,
  };
}

/**
 * Gently ramps horizontal velocity toward `target` with soft strolling inertia (W1).
 * Uses `accelTime` when speeding up and `decelTime` when slowing to a stop (reaches ~95% in that time).
 */
export function approachVelocity(
  cur: { x: number; z: number },
  target: { x: number; z: number },
  dt: number,
  accelTime = PLAYER.accelTime,
  decelTime = PLAYER.decelTime,
): { x: number; z: number } {
  const targetMag = Math.hypot(target.x, target.z);
  const curMag = Math.hypot(cur.x, cur.z);
  const time = targetMag >= curMag ? accelTime : decelTime;
  if (time <= 1e-4 || dt <= 0) return { x: target.x, z: target.z };
  // tau = time / 3 reaches 1 - e^-3 ≈ 95% over `time` seconds.
  const k = 1 - Math.exp((-3 * dt) / time);
  let x = cur.x + (target.x - cur.x) * k;
  let z = cur.z + (target.z - cur.z) * k;
  if (targetMag === 0 && Math.hypot(x, z) < 0.01) {
    x = 0;
    z = 0;
  }
  return { x, z };
}

/** Exponential look smoothing toward target angle (W1); `smoothTime <= 0` snaps immediately. */
export function smoothAngle(current: number, target: number, dt: number, smoothTime = PLAYER.lookSmooth): number {
  if (smoothTime <= 1e-4 || dt <= 0) return target;
  const k = 1 - Math.exp((-3 * dt) / smoothTime);
  return current + (target - current) * k;
}

export function applyLook(yaw: number, pitch: number, dx: number, dy: number): { yaw: number; pitch: number } {
  const limit = (PLAYER.pitchLimitDeg * Math.PI) / 180;
  const sens = PLAYER.mouseSensitivity * activeComfort.mouseSensitivityScale;
  const p = pitch - dy * sens;
  return {
    yaw: yaw - dx * sens,
    pitch: Math.max(-limit, Math.min(limit, p)),
  };
}

export function integrateVertical(vy: number, grounded: boolean, jump: boolean, dt: number): number {
  if (grounded) return jump ? PLAYER.jumpSpeed : 0;
  return vy + PLAYER.gravity * dt;
}
