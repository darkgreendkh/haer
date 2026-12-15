import { expect, test } from 'vitest';
import { RIPPLE_LIFE, RippleRings, rippleGlsl } from '../../../src/scenes/world/ripples';

test('ripple rings never exceed capacity and the oldest is replaced', () => {
  const rings = new RippleRings(4);
  expect(rings.uniforms.uRipples.value).toHaveLength(4);
  for (let i = 0; i < 6; i++) {
    rings.update(i * 0.1);
    rings.spawn(i, -i, 1);
  }
  expect(rings.activeCount()).toBe(4);
  const xs = rings.uniforms.uRipples.value.filter((v) => v.w > 0).map((v) => v.x).sort((a, b) => a - b);
  expect(xs).toEqual([2, 3, 4, 5]);
  // The newest ring starts at the time of the last update.
  const newest = rings.uniforms.uRipples.value.find((v) => v.x === 5)!;
  expect(newest.y).toBe(-5);
  expect(newest.z).toBeCloseTo(0.5, 9);
  expect(rings.uniforms.uRippleTime.value).toBeCloseTo(0.5, 9);
});

test('a ring expires RIPPLE_LIFE seconds after it starts', () => {
  const rings = new RippleRings(3);
  rings.update(10);
  rings.spawn(1, 2, 0.5);
  expect(rings.activeCount()).toBe(1);
  expect(rings.uniforms.uRipples.value.find((v) => v.w > 0)!.w).toBe(0.5);
  rings.update(10 + RIPPLE_LIFE - 0.01);
  expect(rings.activeCount()).toBe(1);
  rings.update(10 + RIPPLE_LIFE + 0.01);
  expect(rings.activeCount()).toBe(0);
  expect(rings.uniforms.uRipples.value.every((v) => v.w === 0)).toBe(true);

  // A freed slot is reused before any live ring is replaced.
  rings.spawn(7, 7);
  expect(rings.activeCount()).toBe(1);
  expect(rings.uniforms.uRipples.value.find((v) => v.w > 0)!.w).toBe(1);
});

test('the GLSL declares the ring uniforms at the given capacity and rippleSlope', () => {
  const glsl = rippleGlsl(16);
  expect(glsl).toContain('uniform vec4 uRipples[ 16 ]');
  expect(glsl).toContain('uniform float uRippleTime');
  expect(glsl).toContain('vec2 rippleSlope( vec2 xz )');
});
