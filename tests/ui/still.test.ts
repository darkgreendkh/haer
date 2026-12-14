import { expect, test } from 'vitest';
import { castleRoute } from '../../src/scenes/grassland/castle/route';
import { stillCameraPose } from '../../src/ui/still';

test('stillCameraPose places eye 1.6 above ground at (8,30) looking at the castle', () => {
  const pose = stillCameraPose((x, z) => x * 0.1 + z * 0.01);
  expect(pose.position.x).toBe(8);
  expect(pose.position.z).toBe(30);
  expect(pose.position.y).toBeCloseTo(0.8 + 0.3 + 1.6);
  expect(pose.feet.x).toBe(8);
  expect(pose.feet.z).toBe(30);
  expect(pose.feet.y).toBeCloseTo(0.8 + 0.3);
  const c = castleRoute.pointAt(0);
  expect(pose.target.toArray()).toEqual([c.x, 10, c.z]);
});
