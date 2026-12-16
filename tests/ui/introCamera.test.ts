import * as THREE from 'three';
import { expect, test } from 'vitest';
import { INTRO_DURATION, IntroCamera } from '../../src/ui/introCamera';

test('IntroCamera gently lifts pitch over INTRO_DURATION and hands off cleanly', () => {
  const cam = new THREE.PerspectiveCamera();
  const intro = new IntroCamera();
  intro.start({ x: 0, y: 1.6, z: 0 }, 0);
  expect(intro.active).toBe(true);

  const first = intro.update(0.05, cam);
  expect(first.active).toBe(true);
  expect(first.pitch).toBeLessThan(0);

  const mid = intro.update(INTRO_DURATION * 0.5, cam);
  expect(mid.active).toBe(true);
  expect(mid.pitch).toBeGreaterThan(first.pitch);

  const end = intro.update(INTRO_DURATION, cam);
  expect(end.active).toBe(false);
  expect(intro.active).toBe(false);
  expect(end.pitch).toBeGreaterThan(0);
  expect(cam.position.z).toBeCloseTo(0, 4);
});

test('IntroCamera can be skipped immediately on player input', () => {
  const cam = new THREE.PerspectiveCamera();
  const intro = new IntroCamera();
  intro.start({ x: 0, y: 1.6, z: 0 }, 0);
  const res = intro.update(0.2, cam, { skipRequested: true });
  expect(res.active).toBe(false);
  expect(intro.active).toBe(false);
});
