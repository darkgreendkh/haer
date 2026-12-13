import { expect, test } from 'vitest';
import { createRampData } from '../../src/render/textures';

test('ramp hard bands', () => {
  const d = createRampData(3, 0, 256);
  expect(new Set(d).size).toBe(3);
  expect(d[255]).toBe(255);
  expect(d[0]).toBeGreaterThanOrEqual(Math.floor(0.35 * 255));
});

test('ramp soft is monotonic with more than bands values', () => {
  const d = createRampData(3, 0.35, 256);
  for (let i = 1; i < d.length; i++) expect(d[i]).toBeGreaterThanOrEqual(d[i - 1]);
  expect(new Set(d).size).toBeGreaterThan(3);
});
