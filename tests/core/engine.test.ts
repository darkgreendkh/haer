import { expect, test, vi } from 'vitest';
import { Engine, clampDt, computeViewport } from '../../src/core/Engine';

test('clampDt clamps huge and negative gaps', () => {
  expect(clampDt(5)).toBe(0.1);
  expect(clampDt(-1)).toBe(0);
  expect(clampDt(0.016)).toBeCloseTo(0.016);
});
test('computeViewport caps pixel ratio and keeps aspect', () => {
  expect(computeViewport(3840, 2160, 3)).toEqual({ width: 3840, height: 2160, pixelRatio: 2, aspect: 3840 / 2160 });
  expect(computeViewport(0, 0, 1)).toEqual({ width: 1, height: 1, pixelRatio: 1, aspect: 1 });
});

test('render loop keeps running when frame() throws, logging each distinct message once', () => {
  const callbacks: Array<(t: number) => void> = [];
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => { callbacks.push(cb); return callbacks.length; });
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  const calls: number[] = [];
  let n = 0;
  // start() only touches the renderer/camera through the frame callback, so a bare prototype instance is enough.
  const engine = Object.create(Engine.prototype) as Engine;
  engine.start((dt) => {
    calls.push(dt);
    n++;
    if (n <= 3) throw new Error(n === 3 ? 'other' : 'boom');
  });
  for (let t = 1; t <= 5; t++) callbacks.shift()!(t * 16);
  expect(calls.length).toBe(5);
  expect(err).toHaveBeenCalledTimes(2); // 'boom' once, 'other' once
  err.mockRestore();
  vi.unstubAllGlobals();
});
