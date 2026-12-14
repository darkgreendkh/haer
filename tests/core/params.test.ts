import { expect, test } from 'vitest';
import { parseParams } from '../../src/core/params';

test('parseParams defaults to the chosen style C', () => {
  expect(parseParams('')).toEqual({ style: 'C', still: false, debug: false, scene: 'grassland' });
  expect(parseParams('?style=b&still=1&debug=1')).toEqual({ style: 'B', still: true, debug: true, scene: 'grassland' });
  expect(parseParams('?style=a').style).toBe('A');
  expect(parseParams('?style=zz').style).toBe('C');
});

test('scene param defaults to grassland and passes other ids through', () => {
  expect(parseParams('').scene).toBe('grassland');
  expect(parseParams('?scene=').scene).toBe('grassland');
  expect(parseParams('?scene=interior').scene).toBe('interior');
});
