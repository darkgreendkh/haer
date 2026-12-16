import { describe, expect, test } from 'vitest';
import { Footsteps } from '../../src/audio/Footsteps';

function walk(fs: Footsteps, seconds: number, speed: number, grounded = true, start = { x: 0, z: 0 }) {
  const p = { x: start.x, y: 0, z: start.z };
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    p.x += speed / 60;
    fs.update(1 / 60, p, grounded);
  }
  return p;
}

describe('Footsteps', () => {
  test('walking pace: about two steps a second; running a little quicker', () => {
    const steps: number[] = [];
    const fs = new Footsteps((w) => steps.push(w));
    walk(fs, 10, 4);
    const walking = steps.length;
    expect(walking).toBeGreaterThanOrEqual(17);
    expect(walking).toBeLessThanOrEqual(21);
    steps.length = 0;
    walk(fs, 10, 7, true, { x: 100, z: 0 });
    expect(steps.length).toBeGreaterThan(walking + 3);
  });

  test('standing still or in the air makes no steps', () => {
    const steps: number[] = [];
    const fs = new Footsteps((w) => steps.push(w));
    walk(fs, 5, 0);
    walk(fs, 0.2, 4, false);
    expect(steps).toEqual([]);
  });

  test('landing after a jump is one heavier step', () => {
    const steps: number[] = [];
    const fs = new Footsteps((w) => steps.push(w));
    walk(fs, 0.6, 0, false);
    walk(fs, 1 / 60, 0, true);
    expect(steps).toEqual([1.6]);
  });

  test('a teleport is not taken for walking', () => {
    const steps: number[] = [];
    const fs = new Footsteps((w) => steps.push(w));
    fs.update(1 / 60, { x: 0, y: 0, z: 0 }, true);
    for (let i = 0; i < 30; i++) fs.update(1 / 60, { x: i * 50, y: 0, z: 0 }, true);
    expect(steps).toEqual([]);
  });
});

test('uneven frames (moving every other frame) still walk', () => {
  const steps: number[] = [];
  const fs = new Footsteps((w) => steps.push(w));
  const p = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 600; i++) {
    if (i % 2 === 0) p.x += 8 / 60;
    fs.update(1 / 60, p, true);
  }
  expect(steps.length).toBeGreaterThanOrEqual(15);
});
