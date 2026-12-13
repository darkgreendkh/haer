import { expect, test } from 'vitest';
import { hash2, mulberry32 } from '../../src/core/random';

test('mulberry32 is deterministic and in range', () => {
  const a = mulberry32(7), b = mulberry32(7);
  for (let k = 0; k < 100; k++) {
    const x = a();
    expect(x).toBe(b());
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(1);
  }
});
test('hash2 differs for neighbours', () => {
  expect(hash2(0, 0, 1)).not.toBe(hash2(1, 0, 1));
  expect(hash2(3, 4, 1)).toBe(hash2(3, 4, 1));
});
