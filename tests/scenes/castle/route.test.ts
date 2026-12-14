import { expect, test } from 'vitest';
import { CASTLE } from '../../../src/config';
import { mulberry32 } from '../../../src/core/random';
import { castleRoute, createRoute } from '../../../src/scenes/grassland/castle/route';
import { castleState } from '../../../src/scenes/grassland/castle/castleState';

test('route length matches the ellipse perimeter', () => {
  const r = createRoute({ ...CASTLE.route });
  const a = 80, b = 50, h = ((a - b) / (a + b)) ** 2;
  const ramanujan = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
  expect(Math.abs(r.length - ramanujan) / ramanujan).toBeLessThan(0.005);
});

test('s = 0 is the point nearest spawn and heads toward +X', () => {
  const p = castleRoute.pointAt(0);
  expect(p.x).toBeCloseTo(0, 3);
  expect(p.z).toBeCloseTo(-50, 3);
  expect(p.y).toBe(0);
  expect(castleRoute.yawAt(0)).toBeCloseTo(-Math.PI / 2, 2);
});

test('pointAt wraps around', () => {
  const L = castleRoute.length;
  expect(castleRoute.pointAt(L + 10).distanceTo(castleRoute.pointAt(10))).toBeLessThan(1e-6);
  expect(castleRoute.pointAt(-10).distanceTo(castleRoute.pointAt(L - 10))).toBeLessThan(1e-6);
});

test('equal arc steps give equal chord lengths', () => {
  for (let s = 0; s < castleRoute.length; s += 7.3) {
    const d = castleRoute.pointAt(s).distanceTo(castleRoute.pointAt(s + 1));
    expect(d).toBeGreaterThan(0.98);
    expect(d).toBeLessThanOrEqual(1.0001);
  }
});

test('distanceTo is within 2 m of brute force near the curve', () => {
  const pts = Array.from({ length: 2048 }, (_, i) => castleRoute.pointAt((i / 2048) * castleRoute.length));
  const rand = mulberry32(3);
  for (let n = 0; n < 500; n++) {
    const p = castleRoute.pointAt(rand() * castleRoute.length);
    const a = rand() * Math.PI * 2, d = rand() * 40;
    const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
    const brute = Math.min(...pts.map((q) => Math.hypot(q.x - x, q.z - z)));
    expect(Math.abs(castleRoute.distanceTo(x, z) - brute)).toBeLessThanOrEqual(2);
  }
});

test('castleState starts undocked at s = 0', () => {
  expect(castleState).toEqual({ routeS: 0, docked: false });
});

test('distanceTo never underestimates by more than 2 m, also far away and inside the ellipse; cutoff gives >= cutoff', () => {
  const pts = Array.from({ length: 4096 }, (_, i) => castleRoute.pointAt((i / 4096) * castleRoute.length));
  const rand = mulberry32(11);
  for (let n = 0; n < 400; n++) {
    const x = (rand() - 0.5) * 600, z = -100 + (rand() - 0.5) * 600;
    const brute = Math.min(...pts.map((q) => Math.hypot(q.x - x, q.z - z)));
    expect(castleRoute.distanceTo(x, z)).toBeGreaterThanOrEqual(brute - 2);
    const cutoff = 44;
    const d = castleRoute.distanceTo(x, z, cutoff);
    if (brute > cutoff + 2) expect(d).toBeGreaterThanOrEqual(cutoff);
    else if (brute < cutoff - 2) expect(Math.abs(d - brute)).toBeLessThanOrEqual(2);
  }
});
