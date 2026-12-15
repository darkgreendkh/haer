import * as THREE from 'three';
import { expect, test } from 'vitest';
import { PORTAL, RAINGARDEN } from '../../../src/config';
import { GRAVEL_HALF_WIDTH, createRaingardenLayout } from '../../../src/scenes/raingarden/layout';
import { expectWorldLayout } from '../../helpers/worldChecks';

const layout = createRaingardenLayout(RAINGARDEN.seed);

test('the layout passes the shared world checks', () => {
  expectWorldLayout(layout, RAINGARDEN.maxWalkSlopeDeg, RAINGARDEN.playableHalf, RAINGARDEN.playableHalf);
  // The return door is in the shed's north wall by the south garden wall: rotY = PI, the spawn faces north.
  expect(layout.returnDoor.rotY).toBe(Math.PI);
  const [, , dz] = layout.returnDoor.position;
  expect(dz).toBeLessThan(-RAINGARDEN.playableHalf + 10);
  const { center, size } = layout.shed;
  expect(dz).toBeCloseTo(center[2] + size[2] / 2 - PORTAL.wallDepth, 6);
  // The greenhouse is in the north, about 12 x 7 m.
  const gh = layout.greenhouse.interior.getSize(new THREE.Vector3());
  expect(layout.greenhouse.interior.getCenter(new THREE.Vector3()).z).toBeGreaterThan(20);
  expect(gh.x).toBeGreaterThan(11);
  expect(gh.x).toBeLessThan(13);
  expect(gh.z).toBeGreaterThan(6);
  expect(gh.z).toBeLessThan(8);
  expect(Object.keys(layout.paths).sort()).toEqual(['arbour', 'birdhouse', 'greenhouse', 'pond']);
  expect(layout.flowerBeds.length).toBeGreaterThanOrEqual(4);
  // The ground is nearly flat: never more than a metre from the paths' level inside the walls.
  for (let x = -46; x <= 46; x += 2.3) {
    for (let z = -46; z <= 46; z += 2.3) {
      if (Math.hypot(x - layout.pond.center[0], z - layout.pond.center[1]) < layout.pond.radius + 0.5) continue;
      expect(Math.abs(layout.heightAt(x, z)), `${x}, ${z}`).toBeLessThan(1);
    }
  }
});

test('every puddle lies on a path and no puddle overlaps the pond', () => {
  expect(layout.puddles.length).toBe(RAINGARDEN.puddles);
  const [px, pz] = layout.pond.center;
  for (const [i, p] of layout.puddles.entries()) {
    const [x, z] = p.center;
    expect(p.radius, `puddle ${i}`).toBeGreaterThan(0.5);
    expect(layout.gravelDistance(x, z), `puddle ${i} off the gravel`).toBeLessThanOrEqual(GRAVEL_HALF_WIDTH - p.radius * 0.5);
    expect(Math.hypot(x - px, z - pz) - p.radius, `puddle ${i} in the pond`).toBeGreaterThan(layout.pond.radius + 0.5);
    // Not under the greenhouse or in the shed.
    expect(layout.greenhouse.interior.containsPoint(new THREE.Vector3(x, 0.5, z))).toBe(false);
    expect(layout.isSheltered({ x, y: 0.5, z })).toBe(false);
    // Puddles never overlap each other.
    for (const [j, q] of layout.puddles.entries()) {
      if (j <= i) continue;
      expect(Math.hypot(x - q.center[0], z - q.center[1]), `puddles ${i}, ${j}`).toBeGreaterThan(p.radius + q.radius);
    }
    // The water sits flat on the path level.
    expect(Math.abs(layout.heightAt(x, z))).toBeLessThan(0.01);
  }
  // The pond sits below the path level.
  expect(layout.pond.waterY).toBeLessThan(layout.heightAt(px + layout.pond.radius + 2, pz));
});

test('the greenhouse door opens into its interior box', () => {
  const { door, interior } = layout.greenhouse;
  const [x, y, z] = door.position;
  const r = door.rotY;
  const along = (d: number, up = 1.2) => new THREE.Vector3(x + d * Math.sin(r), y + up, z + d * Math.cos(r));
  expect(interior.containsPoint(along(1))).toBe(true);
  expect(interior.containsPoint(along(-1))).toBe(false);
  expect(layout.isSheltered(along(1))).toBe(true);
  expect(layout.isSheltered(along(-1))).toBe(false);
  // The threshold is on the ground at the interior's south face.
  expect(y).toBeCloseTo(layout.heightAt(x, z), 3);
  expect(Math.abs(z - interior.min.z)).toBeLessThan(0.3);
  // The greenhouse walk ends inside.
  const walk = layout.paths.greenhouse;
  const [ex, ey, ez] = walk[walk.length - 1];
  expect(layout.isSheltered({ x: ex, y: ey + 1, z: ez })).toBe(true);
});
