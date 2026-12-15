import { expect, test } from 'vitest';
import { cappedSwing, smooth } from '../../../src/scenes/world/propKit';

const DT = 1 / 60;

test('smooth clamps to 0..1 and eases', () => {
  expect(smooth(-1)).toBe(0);
  expect(smooth(0.5)).toBe(0.5);
  expect(smooth(2)).toBe(1);
});

test('a capped swing swings about one kick in its sign and never winds up under mashing', () => {
  for (const sign of [1, -1]) {
    const s = cappedSwing(1, 1.5, 0.3, sign);
    s.kick();
    s.kick(); // the same frame: ignored
    let peak = 0;
    for (let f = 0; f < 30; f++) {
      s.update(DT);
      if (Math.abs(s.angle) > Math.abs(peak)) peak = s.angle;
    }
    expect(Math.sign(peak)).toBe(sign);
    expect(Math.abs(peak)).toBeGreaterThan(0.2);
    expect(Math.abs(peak)).toBeLessThan(0.3);

    let widest = 0;
    for (let f = 0; f < 300; f++) {
      s.kick();
      s.kick();
      s.update(DT);
      widest = Math.max(widest, Math.abs(s.angle));
    }
    expect(widest).toBeLessThan(0.6);
  }
});
