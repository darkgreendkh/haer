import { expect, test } from 'vitest';
import { createLightShafts } from '../../src/render/sunShafts';

test('createLightShafts merges shafts into one draw call and toggles visibility on opacity', () => {
  const shafts = createLightShafts('test-shafts', [
    { origin: [10, 20, 0], direction: [-0.5, -1, 0], length: 15, widthTop: 2, widthBottom: 5 },
    { origin: [0, 20, 10], direction: [-0.5, -1, 0], length: 15, widthTop: 2, widthBottom: 5 },
  ]);
  expect(shafts.mesh.isMesh).toBe(true);
  expect(shafts.mesh.castShadow).toBe(false);
  expect(shafts.mesh.visible).toBe(true);
  shafts.setOpacity(0);
  expect(shafts.mesh.visible).toBe(false);
  shafts.setOpacity(0.2);
  expect(shafts.mesh.visible).toBe(true);
  shafts.update(1.5);
  shafts.dispose();
});
