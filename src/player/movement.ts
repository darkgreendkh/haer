import { PLAYER } from '../config';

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
  const speed = input.run ? PLAYER.runSpeed : PLAYER.walkSpeed;
  const f = input.forward / len;
  const r = input.right / len;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return {
    x: (-sin * f + cos * r) * speed,
    z: (-cos * f - sin * r) * speed,
  };
}

export function applyLook(yaw: number, pitch: number, dx: number, dy: number): { yaw: number; pitch: number } {
  const limit = (PLAYER.pitchLimitDeg * Math.PI) / 180;
  const p = pitch - dy * PLAYER.mouseSensitivity;
  return {
    yaw: yaw - dx * PLAYER.mouseSensitivity,
    pitch: Math.max(-limit, Math.min(limit, p)),
  };
}

export function integrateVertical(vy: number, grounded: boolean, jump: boolean, dt: number): number {
  if (grounded) return jump ? PLAYER.jumpSpeed : 0;
  return vy + PLAYER.gravity * dt;
}
