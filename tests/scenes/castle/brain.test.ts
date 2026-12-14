import { expect, test } from 'vitest';
import { CASTLE } from '../../../src/config';
import { CastleBrain } from '../../../src/scenes/grassland/castle/brain';

const run = (b: CastleBrain, seconds: number, dist: number, planted = true) => {
  let o = b.output; for (let t = 0; t < seconds; t += 0.05) o = b.update(0.05, dist, planted); return o;
};
test('walks up to walkSpeed when nobody is near', () => {
  const o = run(new CastleBrain(), 10, 200);
  expect(o.mode).toBe('walking'); expect(o.speed).toBeCloseTo(CASTLE.walkSpeed, 5);
});
test('stops, kneels, lowers stairs and docks when the player comes close', () => {
  const b = new CastleBrain(); run(b, 10, 200);
  expect(run(b, 0.1, 20).mode).toBe('stopping');
  const o = run(b, 20, 20);
  expect(o).toMatchObject({ mode: 'docked', speed: 0, crouch: 1, stairs: 1 });
});
test('waits for planted feet before kneeling', () => {
  const b = new CastleBrain(); run(b, 10, 200);
  const o = run(b, 20, 20, false);
  expect(o.mode).toBe('stopping'); expect(o.crouch).toBe(0);
});
test('resumes only after the player stays away for resumeDelay', () => {
  const b = new CastleBrain(true);
  expect(run(b, CASTLE.resumeDelay - 0.5, 60).mode).toBe('docked');
  run(b, 0.1, 20);
  expect(run(b, CASTLE.resumeDelay - 0.5, 60).mode).toBe('docked');
  expect(run(b, 1, 60).mode).toBe('raising');
  const o = run(b, 20, 60);
  expect(o.mode).toBe('walking'); expect(o.crouch).toBe(0); expect(o.stairs).toBe(0);
});
test('rising reverses when the player returns', () => {
  const b = new CastleBrain(true); run(b, CASTLE.resumeDelay + 0.1, 60);
  run(b, CASTLE.stairsTime + 0.5, 60);
  const before = b.output.crouch;
  const o = b.update(0.05, 20, true);
  expect(o.mode).toBe('kneeling'); expect(o.crouch).toBeGreaterThanOrEqual(before - 1e-9);
  expect(run(b, 20, 20).mode).toBe('docked');
});
test('outputs stay in range for any dt', () => {
  const b = new CastleBrain();
  for (let i = 0; i < 2000; i++) {
    const o = b.update([0, 0.001, 0.1][i % 3], (i * 37) % 80, i % 5 !== 0);
    expect(o.speed).toBeGreaterThanOrEqual(0); expect(o.speed).toBeLessThanOrEqual(CASTLE.walkSpeed);
    for (const v of [o.crouch, o.stairs]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  }
});
test('dt = 0 changes nothing and output is a snapshot', () => {
  const b = new CastleBrain(); run(b, 4, 200);
  const before = { ...b.output };
  b.update(0, 10, true);
  expect(b.output).toEqual(before);
  (b.output as { speed: number }).speed = 99;
  expect(b.output.speed).toBe(before.speed);
});
test('stopping returns to walking when the player leaves; kneeling is not interrupted', () => {
  const b = new CastleBrain(); run(b, 10, 200); run(b, 1, 20);
  expect(run(b, 0.1, 60).mode).toBe('walking');
  run(b, 10, 200); run(b, 3.5, 20); run(b, 0.5, 20);
  expect(run(b, 0.5, 60).mode).toBe('kneeling');
  expect(run(b, 20, 60).mode).toBe('walking');
});
