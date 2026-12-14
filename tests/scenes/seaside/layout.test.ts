import { expect, test } from 'vitest';
import { PORTAL, SEASIDE } from '../../../src/config';
import { createSeasideLayout } from '../../../src/scenes/seaside/layout';

test('walkable ground is never steeper than the limit', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  const maxTan = Math.tan((SEASIDE.maxWalkSlopeDeg * Math.PI) / 180);

  for (const [name, pts] of Object.entries(layout.paths)) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, , z0] = pts[i];
      const [x1, , z1] = pts[i + 1];
      const dist = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(dist / 0.5));
      for (let s = 0; s < steps; s++) {
        const u0 = s / steps;
        const u1 = (s + 1) / steps;
        const ax = x0 + (x1 - x0) * u0;
        const az = z0 + (z1 - z0) * u0;
        const bx = x0 + (x1 - x0) * u1;
        const bz = z0 + (z1 - z0) * u1;
        const stepDist = Math.hypot(bx - ax, bz - az);
        const dy = Math.abs(layout.heightAt(bx, bz) - layout.heightAt(ax, az));
        const slopeDeg = (Math.atan2(dy, stepDist) * 180) / Math.PI;
        expect(dy / stepDist, `${name} seg ${i} step ${s}: ${slopeDeg.toFixed(1)} deg`).toBeLessThanOrEqual(maxTan + 1e-4);
      }
    }
  }
});

test('the return door has the same doorway as the magic door', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  expect(layout.returnDoor.rotY).toBe(0);
  const [rx, ry, rz] = layout.returnDoor.position;
  expect(ry).toBeCloseTo(layout.heightAt(rx, rz), 3);

  // No house collider occupies the doorway or vestibule behind the return door
  const blocksDoorway = layout.colliders.some((c) => {
    if (c.rotY || c.tiltX) return false;
    const [cx, cy, cz] = c.center;
    const [sx, sy, sz] = c.size;
    return (
      Math.abs(rx - cx) < sx / 2 + PORTAL.doorWidth * 0.45 &&
      Math.abs(ry + PORTAL.doorHeight * 0.5 - cy) < sy / 2 &&
      Math.abs(rz + 0.4 - cz) < sz / 2
    );
  });
  expect(blocksDoorway).toBe(false);
});

test('every path starts at the magic-door spawn and stays inside the playable area', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  const [rx, ry, rz] = layout.returnDoor.position;

  for (const [name, pts] of Object.entries(layout.paths)) {
    expect(pts.length, name).toBeGreaterThanOrEqual(2);
    expect(pts[0][0], `${name} start x`).toBeCloseTo(rx, 2);
    expect(pts[0][1], `${name} start y`).toBeCloseTo(ry, 2);
    expect(pts[0][2], `${name} start z`).toBeCloseTo(rz - 1.5, 2);
    for (const [x, y, z] of pts) {
      expect(Math.abs(x), `${name} x=${x}`).toBeLessThanOrEqual(SEASIDE.playableHalfX);
      expect(Math.abs(z), `${name} z=${z}`).toBeLessThanOrEqual(SEASIDE.playableHalfZ);
      expect(y, `${name} y=${y}`).toBeGreaterThan(layout.seaLevel);
    }
  }

  expect(layout.houses.length).toBeGreaterThanOrEqual(10);
  expect(layout.houses.length).toBeLessThanOrEqual(14);
});
