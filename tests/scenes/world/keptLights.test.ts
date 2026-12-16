// @vitest-environment jsdom
import * as THREE from 'three';
import { beforeEach, expect, test } from 'vitest';
import { KeptLightsGroup, MAX_KEPT_LIGHTS } from '../../../src/scenes/world/keptLights';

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
