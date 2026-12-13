import { expect, test } from 'vitest';
import { parseParams } from '../../src/core/params';

test('parseParams', () => {
  expect(parseParams('')).toEqual({ style: 'A', still: false, debug: false });
  expect(parseParams('?style=b&still=1&debug=1')).toEqual({ style: 'B', still: true, debug: true });
  expect(parseParams('?style=zz').style).toBe('A');
});
