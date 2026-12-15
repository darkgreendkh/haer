import * as THREE from 'three';
import { expect, test } from 'vitest';
import { PLAYER, STARLAKE } from '../../../src/config';
import { createFireflies } from '../../../src/scenes/starlake/fireflies';
import { createStarlakeLayout } from '../../../src/scenes/starlake/layout';

const BLOOM_THRESHOLD = 0.85;

function luminance(c: THREE.Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

/** Distance from p to the player's body: the vertical segment from the feet to 1.8 m above them. */
function distToBody(p: THREE.Vector3, feet: THREE.Vector3): number {
  const y = Math.min(Math.max(p.y, feet.y), feet.y + 1.8);
  return Math.hypot(p.x - feet.x, p.y - y, p.z - feet.z);
}

test('fireflies scatter from a player standing among them and come home after they leave', () => {
  const layout = createStarlakeLayout(STARLAKE.seed);
  const ff = createFireflies(layout, STARLAKE.seed);
  const n = STARLAKE.fireflies;
  const p = new THREE.Vector3();
  const home = new THREE.Vector3();
  const [mx, mz] = layout.meadow.center;
  const player = new THREE.Vector3(mx, layout.heightAt(mx, mz), mz);

  // Some fireflies live right where the player will stand.
  let near = 0;
  for (let i = 0; i < n; i++) {
    ff.homeOf(i, home);
    if (Math.hypot(home.x - mx, home.z - mz) < STARLAKE.scatterRadius) near++;
  }
  expect(near).toBeGreaterThan(3);

  const aboveGround = () => {
    for (let i = 0; i < n; i++) {
      ff.positionOf(i, p);
      expect(p.y, `firefly ${i} above the ground`).toBeGreaterThan(layout.heightAt(p.x, p.z) + 0.2);
    }
  };

  const dt = 1 / 60;
  let elapsed = 0;
  for (let f = 0; f < 30; f++) {
    elapsed += dt;
    ff.update(dt, elapsed, player);
    aboveGround();
  }
  for (let i = 0; i < n; i++) {
    ff.positionOf(i, p);
    expect(distToBody(p, player), `firefly ${i} too close to the player`).toBeGreaterThanOrEqual(PLAYER.capsuleRadius + 0.3);
  }

  // The player walks away; scatterTime + 2 s later every firefly is back near home.
  const away = new THREE.Vector3(...layout.paths['west-shore'][layout.paths['west-shore'].length - 1]);
  const frames = Math.round((STARLAKE.scatterTime + 2) / dt);
  for (let f = 0; f < frames; f++) {
    elapsed += dt;
    ff.update(dt, elapsed, away);
    aboveGround();
  }
  for (let i = 0; i < n; i++) {
    ff.positionOf(i, p);
    ff.homeOf(i, home);
    expect(p.distanceTo(home), `firefly ${i} not back home`).toBeLessThan(1.5);
  }
  ff.dispose();
});

test('fireflies stay clear of a player running through the meadow', () => {
  const layout = createStarlakeLayout(STARLAKE.seed);
  const p = new THREE.Vector3();
  const home = new THREE.Vector3();
  const [, mz] = layout.meadow.center;
  // Runs at PLAYER.runSpeed in straight lines across the meadow (south to north, 12 m either side of its centre),
  // each aimed straight at one firefly, which is the hardest case: it can only flee ahead of the player.
  // Reaction window: the first 0.2 s of each run (every run starts well clear of the fireflies, so it is a margin).
  const REACTION = 0.2;
  const dt = 1 / 60;
  const frames = Math.round(24 / PLAYER.runSpeed / dt);
  const player = new THREE.Vector3();
  let checked = 0;
  for (let target = 0; target < STARLAKE.fireflies; target += 20) {
    const ff = createFireflies(layout, STARLAKE.seed);
    ff.homeOf(target, home);
    const x = home.x;
    for (let f = 1; f <= frames; f++) {
      const z = mz - 12 + PLAYER.runSpeed * f * dt;
      player.set(x, layout.heightAt(x, z), z);
      ff.update(dt, f * dt, player);
      if (f * dt < REACTION) continue;
      for (let i = 0; i < STARLAKE.fireflies; i++) {
        ff.positionOf(i, p);
        expect(distToBody(p, player), `run at firefly ${target}, frame ${f}: firefly ${i} too close`).toBeGreaterThanOrEqual(PLAYER.capsuleRadius + 0.3);
      }
      checked++;
    }
    ff.dispose();
  }
  expect(checked).toBeGreaterThan(8 * 150);
});

test('firefly homes hang 0.5 to 2.5 m above the meadow', () => {
  const layout = createStarlakeLayout(STARLAKE.seed);
  const ff = createFireflies(layout, STARLAKE.seed);
  const home = new THREE.Vector3();
  const [mx, mz] = layout.meadow.center;
  for (let i = 0; i < STARLAKE.fireflies; i++) {
    ff.homeOf(i, home);
    expect(Math.hypot(home.x - mx, home.z - mz)).toBeLessThanOrEqual(layout.meadow.radius + 1e-6);
    const ground = Math.max(layout.heightAt(home.x, home.z), layout.waterY);
    expect(home.y - ground).toBeGreaterThanOrEqual(0.5 - 1e-6);
    expect(home.y - ground).toBeLessThanOrEqual(2.5 + 1e-6);
  }
  ff.dispose();
});

test('fireflies and motes are one draw call each and glow above the bloom threshold', () => {
  const layout = createStarlakeLayout(STARLAKE.seed);
  const ff = createFireflies(layout, STARLAKE.seed);
  for (const [points, count] of [[ff.fireflies, STARLAKE.fireflies], [ff.motes, STARLAKE.motes]] as const) {
    expect(points.isPoints).toBe(true);
    expect(points.children).toHaveLength(0);
    expect(Array.isArray(points.material)).toBe(false);
    expect(points.geometry.getAttribute('position').count).toBe(count);
    expect(points.frustumCulled).toBe(false);
    const mat = points.material as THREE.ShaderMaterial;
    expect(mat.blending).toBe(THREE.AdditiveBlending);
    expect(mat.depthWrite).toBe(false);
    expect(mat.fragmentShader).toContain('#include <tonemapping_fragment>');
    // The dimmest moment of the flicker still clears the threshold at the core of each point.
    const core = luminance(mat.uniforms.uColor.value as THREE.Color) * (mat.uniforms.uFlickerMin.value as number);
    expect(core).toBeGreaterThan(BLOOM_THRESHOLD);
  }
  ff.dispose();
});

test('motes drift over the lake and ignore the player', () => {
  const layout = createStarlakeLayout(STARLAKE.seed);
  const a = createFireflies(layout, STARLAKE.seed);
  const b = createFireflies(layout, STARLAKE.seed);
  const dt = 1 / 60;
  for (let f = 1; f <= 60; f++) {
    a.update(dt, f * dt, new THREE.Vector3(0, 0, 0));
    b.update(dt, f * dt, new THREE.Vector3(500, 0, 500));
  }
  const pa = a.motes.geometry.getAttribute('position');
  const pb = b.motes.geometry.getAttribute('position');
  for (let i = 0; i < STARLAKE.motes; i++) {
    expect(pa.getX(i)).toBe(pb.getX(i));
    expect(pa.getY(i)).toBe(pb.getY(i));
    const r = Math.hypot(pa.getX(i), pa.getZ(i));
    expect(r).toBeLessThan(layout.shoreRadiusAt(Math.atan2(pa.getZ(i), pa.getX(i))));
    expect(pa.getY(i)).toBeGreaterThan(layout.waterY + 0.2);
  }
  a.dispose();
  b.dispose();
});
