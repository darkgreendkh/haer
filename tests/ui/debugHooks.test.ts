import { expect, test } from 'vitest';
import { DebugHooks } from '../../src/ui/debugHooks';

test('installing a new set removes the previous keys', () => {
  const target: Record<string, unknown> = {};
  const hooks = new DebugHooks(target);
  hooks.install({ __castle: 1, __teleport: 2 });
  expect(Object.keys(target)).toEqual(['__castle', '__teleport']);
  hooks.install({ __goRoom: 3 });
  expect(Object.keys(target)).toEqual(['__goRoom']);
  expect(target.__goRoom).toBe(3);
  hooks.clear();
  expect(Object.keys(target)).toEqual([]);
});
