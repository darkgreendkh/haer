import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { PRECOMPILE_TIMEOUT_MS, precompile } from '../../src/render/precompile';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('precompile compiles against the given target and restores the previous one', async () => {
  const previous = new THREE.WebGLRenderTarget(16, 16);
  const target = new THREE.WebGLRenderTarget(32, 32);
  let current: THREE.WebGLRenderTarget | null = previous;
  let targetDuringCompile: THREE.WebGLRenderTarget | null = null;
  const setCalls: Array<THREE.WebGLRenderTarget | null> = [];

  const fake = {
    getRenderTarget: () => current,
    setRenderTarget: (rt: THREE.WebGLRenderTarget | null) => {
      current = rt;
      setCalls.push(rt);
    },
    initTexture: vi.fn(),
    compileAsync: vi.fn(async (s: THREE.Object3D) => {
      targetDuringCompile = current;
      return s;
    }),
  };

  await precompile(fake, new THREE.Scene(), new THREE.PerspectiveCamera(), target);
  expect(targetDuringCompile).toBe(target);
  expect(fake.getRenderTarget()).toBe(previous);
  expect(setCalls).toEqual([target, previous]);
  previous.dispose();
  target.dispose();
});

test('precompile gives up after the timeout when compileAsync never resolves', async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const previous = new THREE.WebGLRenderTarget(16, 16);
  const target = new THREE.WebGLRenderTarget(32, 32);
  let current: THREE.WebGLRenderTarget | null = previous;

  const neverResolves = {
    getRenderTarget: () => current,
    setRenderTarget: (rt: THREE.WebGLRenderTarget | null) => { current = rt; },
    compileAsync: () => new Promise<THREE.Object3D>(() => {}),
  };

  const p = precompile(neverResolves, new THREE.Scene(), new THREE.PerspectiveCamera(), target);
  await vi.advanceTimersByTimeAsync(PRECOMPILE_TIMEOUT_MS + 1);
  await expect(p).resolves.toBeUndefined();
  expect(neverResolves.getRenderTarget()).toBe(previous);
  expect(warn).toHaveBeenCalled();
  previous.dispose();
  target.dispose();
});
