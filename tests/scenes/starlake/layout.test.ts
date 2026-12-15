import { beforeAll, expect, test } from 'vitest';
import { PLAYER, STARLAKE } from '../../../src/config';
import { PhysicsWorld, initPhysics } from '../../../src/physics/PhysicsWorld';
import { createStarlakeLayout } from '../../../src/scenes/starlake/layout';
import { expectWorldLayout } from '../../helpers/worldChecks';

beforeAll(async () => {
  await initPhysics();
});

test('the layout passes the shared world checks', () => {
  const layout = createStarlakeLayout(STARLAKE.seed);
  expectWorldLayout(layout, STARLAKE.maxWalkSlopeDeg, STARLAKE.playableHalf, STARLAKE.playableHalf);
  expect(layout.returnDoor.rotY).toBe(0);
  expect(layout.waterY).toBe(0);
  // The boathouse is on the north shore, the meadow on the east shore.
  expect(layout.returnDoor.position[2]).toBeGreaterThan(STARLAKE.lakeRadius);
  expect(layout.meadow.center[0]).toBeGreaterThan(STARLAKE.lakeRadius);
  for (let deg = 0; deg < 360; deg += 1) {
    const r = layout.shoreRadiusAt((deg * Math.PI) / 180);
    expect(r).toBeGreaterThanOrEqual(STARLAKE.lakeRadius - 3);
    expect(r).toBeLessThanOrEqual(STARLAKE.lakeRadius + 3);
  }
  // Every path stays on dry land (or the jetty deck).
  for (const [name, pts] of Object.entries(layout.paths)) {
    for (const [, y] of pts) expect(y, `${name} y=${y}`).toBeGreaterThan(layout.waterY + 0.2);
  }
  // The jetty reaches about 14 m into the lake and is 2.4 m wide.
  const [tx, tz] = layout.jetty.to;
  const reach = layout.shoreRadiusAt(Math.atan2(tz, tx)) - Math.hypot(tx, tz);
  expect(layout.jetty.width).toBe(2.4);
  expect(reach).toBeGreaterThan(12);
  expect(reach).toBeLessThan(16);
});

test('the shoreline fence covers the whole shore except where the jetty meets it', () => {
  const layout = createStarlakeLayout(STARLAKE.seed);
  const physics = new PhysicsWorld();
  for (const c of layout.colliders) {
    physics.addBox(
      { x: c.center[0], y: c.center[1], z: c.center[2] },
      { x: c.size[0] / 2, y: c.size[1] / 2, z: c.size[2] / 2 },
      c.rotY ?? 0,
      c.tiltX ?? 0,
    );
  }
  const [jx] = layout.jetty.from;
  let excused = 0;
  for (let deg = 0; deg < 360; deg += 2) {
    const a = (deg * Math.PI) / 180;
    const shore = layout.shoreRadiusAt(a);
    // Where this ray crosses the shoreline: inside the jetty's gap (between its rails) it may pass.
    const cx = shore * Math.cos(a);
    const cz = shore * Math.sin(a);
    if (cz > 0 && Math.abs(cx - jx) < layout.jetty.width / 2 + 0.2) {
      excused++;
      continue;
    }
    const r0 = shore + 5;
    const ox = r0 * Math.cos(a);
    const oz = r0 * Math.sin(a);
    const origin = { x: ox, y: layout.heightAt(ox, oz) + 1, z: oz };
    const hit = physics.castRay(origin, { x: -Math.cos(a), y: 0, z: -Math.sin(a) }, 5);
    expect(hit, `ray at ${deg} deg crosses the shore unhindered`).not.toBeNull();
  }
  expect(excused).toBeGreaterThanOrEqual(1);
  expect(excused).toBeLessThanOrEqual(3);
  physics.dispose();
});

test('the jetty deck is walkable from the shore', () => {
  const layout = createStarlakeLayout(STARLAKE.seed);
  const { from, to, width, deckY } = layout.jetty;
  const [fx, fz] = from;
  // The deck starts on dry land, a small step up from the ground there.
  expect(Math.hypot(fx, fz)).toBeGreaterThan(layout.shoreRadiusAt(Math.atan2(fz, fx)));
  const ground = layout.heightAt(fx, fz + 0.3);
  expect(Math.abs(deckY - ground)).toBeLessThanOrEqual(PLAYER.stepHeight);
  expect(deckY).toBeGreaterThan(layout.waterY + 0.2);
  // heightAt reports the deck along its whole length.
  for (let t = 0.05; t <= 0.95; t += 0.1) {
    const x = fx + (to[0] - fx) * t;
    const z = fz + (to[1] - fz) * t;
    expect(layout.heightAt(x, z)).toBe(deckY);
    expect(layout.heightAt(x + width / 2 - 0.05, z)).toBe(deckY);
  }
});

test('the treeline height is the base plus the sum of its sine terms', () => {
  const layout = createStarlakeLayout(STARLAKE.seed);
  const { base, terms } = layout.treeline;
  expect(terms.length).toBeGreaterThanOrEqual(3);
  for (const az of [0, 0.7, 2.1, -1.3, 3.0]) {
    let h = base;
    for (const [amp, freq, phase] of terms) h += amp * Math.sin(freq * az + phase);
    expect(layout.treelineHeight(az)).toBeCloseTo(h, 9);
  }
  // Seamless around the circle.
  expect(layout.treelineHeight(-Math.PI)).toBeCloseTo(layout.treelineHeight(Math.PI), 6);
});
