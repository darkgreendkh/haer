import { expect, test } from 'vitest';
import { Pulse, Spinner, Swing, Toggle } from '../../src/interact/behaviours';

test('Toggle eases from 0 to 1 in its duration and reverses mid-way without a jump', () => {
  const t = new Toggle(0.5);
  expect(t.open).toBe(false);
  expect(t.t).toBe(0);
  expect(t.moving).toBe(false);

  t.toggle();
  expect(t.open).toBe(true);
  expect(t.moving).toBe(true);
  for (let i = 0; i < 15; i++) t.update(1 / 60);
  const mid = t.t;
  expect(mid).toBeGreaterThan(0.2);
  expect(mid).toBeLessThan(0.8);

  t.toggle();
  t.update(1 / 60);
  expect(Math.abs(t.t - mid)).toBeLessThan(0.1);

  for (let i = 0; i < 60; i++) t.update(1 / 60);
  expect(t.t).toBe(0);
  expect(t.moving).toBe(false);

  // Full open
  t.toggle();
  for (let i = 0; i < 30; i++) t.update(1 / 60);
  expect(t.t).toBe(1);
  expect(t.moving).toBe(false);
});

test('Spinner slows down to rest', () => {
  const s = new Spinner(1.2);
  s.kick(6);
  for (let i = 0; i < 600; i++) s.update(1 / 60);
  expect(Math.abs(s.velocity)).toBeLessThan(0.01);
  expect(s.angle).toBeGreaterThan(0);
});

test('Spinner kicks stack only up to twice a single kick', () => {
  const s = new Spinner(1.2);
  for (let i = 0; i < 10; i++) s.kick(6);
  expect(s.velocity).toBe(12);
  for (let i = 0; i < 10; i++) s.kick(-6);
  expect(s.velocity).toBe(-12);
});

test('Swing returns to rest and never gains energy, even at dt = 0.1', () => {
  const sw = new Swing(1.5, 1.5);
  sw.kick(4);
  const peaks: number[] = [];
  let prevAngle = 0;
  let maxSoFar = 0;
  for (let i = 0; i < 120; i++) {
    sw.update(0.1);
    const a = Math.abs(sw.angle);
    if (a > maxSoFar) maxSoFar = a;
    if (Math.sign(sw.angle) !== Math.sign(prevAngle) && prevAngle !== 0) {
      peaks.push(maxSoFar);
      maxSoFar = a;
    }
    prevAngle = sw.angle;
  }
  expect(Math.abs(sw.angle)).toBeLessThan(0.01);
  // Envelope peaks must be non-increasing (never gaining energy)
  for (let i = 1; i < peaks.length; i++) {
    expect(peaks[i]).toBeLessThanOrEqual(peaks[i - 1] + 1e-4);
  }
});

test('Pulse goes up and back to zero', () => {
  const p = new Pulse(0.4);
  expect(p.t).toBe(0);
  p.trigger();
  let peak = 0;
  for (let i = 0; i < 30; i++) {
    p.update(0.02);
    if (p.t > peak) peak = p.t;
  }
  expect(peak).toBeCloseTo(1, 1);
  expect(p.t).toBe(0);
});
