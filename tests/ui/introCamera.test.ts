import * as THREE from 'three';
import { expect, test } from 'vitest';
import { INTRO_DURATION, INTRO_HURRY_SECONDS, IntroCamera } from '../../src/ui/introCamera';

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

test('IntroCamera eases out quickly on player input instead of jumping the eye', () => {
  const cam = new THREE.PerspectiveCamera();
  const intro = new IntroCamera();
  intro.start({ x: 0, y: 1.6, z: 0 }, 0);
  intro.update(0.1, cam);
  const z0 = cam.position.z;
  const step = intro.update(1 / 60, cam, { hurry: true });
  expect(step.active).toBe(true);
  // One frame moves only a small part of the remaining 0.7 m drift.
  expect(z0 - cam.position.z).toBeLessThan(0.2);
  let frames = 1;
  while (intro.active && frames < 200) {
    intro.update(1 / 60, cam);
    frames++;
  }
  expect(frames / 60).toBeLessThanOrEqual(INTRO_HURRY_SECONDS + 0.05);
  expect(cam.position.z).toBeCloseTo(0, 4);
});
