import { expect, test } from 'vitest';
import { applyLook, desiredHorizontalVelocity, integrateVertical } from '../../src/player/movement';

test('forward at yaw 0 moves -Z at walk speed', () => {
  const v = desiredHorizontalVelocity({ forward: 1, right: 0, run: false, jump: false }, 0);
  expect(v.x).toBeCloseTo(0);
  expect(v.z).toBeCloseTo(-4);
});
test('right at yaw 0 moves +X; yaw +90° turns forward to -X', () => {
  expect(desiredHorizontalVelocity({ forward: 0, right: 1, run: false, jump: false }, 0).x).toBeCloseTo(4);
  expect(desiredHorizontalVelocity({ forward: 1, right: 0, run: false, jump: false }, Math.PI / 2).x).toBeCloseTo(-4);
});
test('diagonal is normalized; run uses 7', () => {
  const v = desiredHorizontalVelocity({ forward: 1, right: 1, run: true, jump: false }, 0);
  expect(Math.hypot(v.x, v.z)).toBeCloseTo(7);
});
test('no input gives zero velocity', () => {
  expect(desiredHorizontalVelocity({ forward: 0, right: 0, run: true, jump: false }, 1)).toEqual({ x: 0, z: 0 });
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
