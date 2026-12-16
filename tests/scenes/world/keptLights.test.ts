// @vitest-environment jsdom
import * as THREE from 'three';
import { beforeEach, describe, expect, test } from 'vitest';
import { KEPT_LIGHT_REACH, KeptLightsGroup, MAX_KEPT_LIGHTS, keptLightSpot } from '../../../src/scenes/world/keptLights';

beforeEach(() => {
  localStorage.clear();
});

test('kept lights persist quietly across visits and recycle cleanly past the cap', () => {
  const first = new KeptLightsGroup('starlake');
  expect(first.count).toBe(0);

  for (let i = 0; i < MAX_KEPT_LIGHTS + 2; i++) {
    expect(first.place(new THREE.Vector3(i, 0.05, -i))).toBe(true);
  }
  expect(first.count).toBe(MAX_KEPT_LIGHTS);
  first.update(1.2);
  first.dispose();

  // Re-opening the same world restores the kept lights automatically.
  const second = new KeptLightsGroup('starlake');
  expect(second.count).toBe(MAX_KEPT_LIGHTS);
  second.dispose();
});

describe('keptLightSpot (H3 placement)', () => {
  const feet = new THREE.Vector3(2, 1, 3);
  const flat = { castRay: () => null, castRayDown: () => 1 };

  test('sets the light down a little ahead on open ground', () => {
    const p = keptLightSpot(flat, feet, 0);
    expect(p.x).toBeCloseTo(2, 5);
    expect(p.z).toBeCloseTo(3 - KEPT_LIGHT_REACH, 5);
    expect(p.y).toBeCloseTo(1.01, 5);
  });

  test('pulls back from a wall instead of sinking into it', () => {
    const p = keptLightSpot({ castRay: () => 0.5, castRayDown: () => 1 }, feet, 0);
    expect(3 - p.z).toBeCloseTo(0.3, 5);
  });

  test('rests on a raised surface such as a low table', () => {
    const p = keptLightSpot({ castRay: () => null, castRayDown: () => 1.4 }, feet, 0);
    expect(p.y).toBeCloseTo(1.41, 5);
  });

  test('stays at the feet when the ground falls away ahead (deck edge, water)', () => {
    const drop = keptLightSpot({ castRay: () => null, castRayDown: () => 0.2 }, feet, 0);
    expect([drop.x, drop.z]).toEqual([2, 3]);
    const none = keptLightSpot({ castRay: () => null, castRayDown: () => null }, feet, 0);
    expect([none.x, none.z]).toEqual([2, 3]);
  });
});
