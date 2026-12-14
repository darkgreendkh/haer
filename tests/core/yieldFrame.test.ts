import { describe, expect, test } from 'vitest';
import { yieldFrame } from '../../src/core/yieldFrame';

describe('yieldFrame', () => {
  test('yieldFrame resolves after pending microtasks', async () => {
    const order: string[] = [];
    void Promise.resolve().then(() => { order.push('micro'); });
    await yieldFrame();
    order.push('yield');
    expect(order).toEqual(['micro', 'yield']);
  });
});
