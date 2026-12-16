import * as THREE from 'three';
import { expect, test } from 'vitest';
import { createSunshower } from '../../../src/scenes/grassland/sunshower';

test('sunshower weather modes toggle golden drizzle and watercolour rainbow cleanly', () => {
  const fx = createSunshower(42);
  const cam = new THREE.Vector3(0, 2, 10);

  fx.setMode('clear');
  fx.update(0, cam, false);
  const [rain, rainbow] = fx.group.children;
  expect(rain.visible).toBe(false);
  expect(rainbow.visible).toBe(false);

  fx.setMode('sunshower');
  fx.update(1, cam, false);
  expect(rain.visible).toBe(true);
  expect(rainbow.visible).toBe(true);

  fx.setMode('rainbow');
  fx.update(2, cam, false);
  expect(rain.visible).toBe(false);
  expect(rainbow.visible).toBe(true);

  fx.dispose();
});
