import * as THREE from 'three';
import { expect, test } from 'vitest';
import { RELEASE_BY_SCENE, ReleaseRitualSystem } from '../../../src/scenes/world/releaseRitual';

test('release ritual objects drift peacefully away and dissolve completely', () => {
  expect(Object.keys(RELEASE_BY_SCENE).sort()).toEqual(['seaside', 'snowpeak', 'starlake']);

  const sys = new ReleaseRitualSystem();
  sys.spawn('lantern', new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1));
  sys.spawn('boat', new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0));
  sys.spawn('paper', new THREE.Vector3(0, 2, 0), new THREE.Vector3(0.8, 0, -0.5));
  expect(sys.activeCount).toBe(3);

  sys.update(2.0, 2.0);
  expect(sys.activeCount).toBe(3);
  expect(sys.group.children[0].position.z).toBeLessThan(-1);
  expect(sys.group.children[2].position.y).toBeGreaterThan(2.5);

  // Paper dissolves after 22 s; lantern and boat dissolve after 26 s.
  sys.update(21.0, 23.0);
  expect(sys.activeCount).toBe(2);
  sys.update(4.0, 27.0);
  expect(sys.activeCount).toBe(0);

  sys.dispose();
});
