import { expect, test } from 'vitest';
import { PLAYER } from '../../src/config';
import { applyLook, approachVelocity, desiredHorizontalVelocity, integrateVertical, smoothAngle } from '../../src/player/movement';

test('forward at yaw 0 moves -Z at walk speed', () => {
  const v = desiredHorizontalVelocity({ forward: 1, right: 0, run: false, jump: false }, 0);
  expect(v.x).toBeCloseTo(0);
  expect(v.z).toBeCloseTo(-PLAYER.walkSpeed);
});
test('right at yaw 0 moves +X; yaw +90° turns forward to -X', () => {
  expect(desiredHorizontalVelocity({ forward: 0, right: 1, run: false, jump: false }, 0).x).toBeCloseTo(PLAYER.walkSpeed);
  expect(desiredHorizontalVelocity({ forward: 1, right: 0, run: false, jump: false }, Math.PI / 2).x).toBeCloseTo(-PLAYER.walkSpeed);
});
test('diagonal is normalized; run uses 7', () => {
  const v = desiredHorizontalVelocity({ forward: 1, right: 1, run: true, jump: false }, 0);
  expect(Math.hypot(v.x, v.z)).toBeCloseTo(7);
});
test('no input gives zero velocity', () => {
  expect(desiredHorizontalVelocity({ forward: 0, right: 0, run: true, jump: false }, 1)).toEqual({ x: 0, z: 0 });
});
test('approachVelocity eases gently into walk speed and back to zero (W1)', () => {
  let v = { x: 0, z: 0 };
  // Halfway through accelTime, velocity has accelerated smoothly without snapping.
  v = approachVelocity(v, { x: 0, z: -PLAYER.walkSpeed }, 0.12);
  expect(Math.abs(v.z)).toBeGreaterThan(1.5);
  expect(Math.abs(v.z)).toBeLessThan(PLAYER.walkSpeed);
  // After 0.5 s it settles very close to target.
  v = approachVelocity(v, { x: 0, z: -PLAYER.walkSpeed }, 0.5);
  expect(v.z).toBeCloseTo(-PLAYER.walkSpeed, 2);
  // Stopping decays cleanly to 0.
  for (let i = 0; i < 60; i++) v = approachVelocity(v, { x: 0, z: 0 }, 1 / 60);
  expect(v).toEqual({ x: 0, z: 0 });
});
test('smoothAngle gently approaches target angle', () => {
  const a = smoothAngle(0, 1, 0.02, 0.04);
  expect(a).toBeGreaterThan(0.5);
  expect(a).toBeLessThan(1);
});
test('pitch clamps to ±85°', () => {
  expect(applyLook(0, 0, 0, -1e6).pitch).toBeCloseTo((85 * Math.PI) / 180);
  expect(applyLook(0, 0, 0, 1e6).pitch).toBeCloseTo((-85 * Math.PI) / 180);
});
test('mouse right (dx>0) decreases yaw', () => {
  expect(applyLook(0, 0, 100, 0).yaw).toBeCloseTo(-0.2);
});
test('vertical: jump when grounded, gravity in air', () => {
  expect(integrateVertical(0, true, true, 0.016)).toBe(5);
  expect(integrateVertical(0, true, false, 0.016)).toBe(0);
  expect(integrateVertical(2, false, false, 0.5)).toBeCloseTo(-7);
});
