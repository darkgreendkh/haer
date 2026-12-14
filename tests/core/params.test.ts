import { expect, test } from 'vitest';
import { parseParams } from '../../src/core/params';

test('parseParams defaults to the chosen style C', () => {
  expect(parseParams('')).toEqual({ style: 'C', still: false, debug: false });
  expect(parseParams('?style=b&still=1&debug=1')).toEqual({ style: 'B', still: true, debug: true });
  expect(parseParams('?style=a').style).toBe('A');
  expect(parseParams('?style=zz').style).toBe('C');
});
