import { expect, test } from 'vitest';
import {
  DEFAULT_COMFORT,
  applyComfortSettings,
  comfortUniforms,
  loadComfortSettings,
  loadWorldMemory,
  patchWorldMemory,
  sanitizeComfort,
  saveComfortSettings,
} from '../../src/core/settings';

function makeFakeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

test('comfort settings clamp to safe bounds and persist cleanly', () => {
  const store = makeFakeStorage();
  const clamped = sanitizeComfort({ fovDeg: 140, mouseSensitivityScale: 0.1, walkSpeed: 9, reducedMotion: true });
  expect(clamped).toEqual({
    fovDeg: 90,
    mouseSensitivityScale: 0.5,
    walkSpeed: 4.0,
    reducedMotion: true,
    showInscriptions: true,
    seasons: { grassland: 'auto', raingarden: 'auto', seaside: 'auto', snowpeak: 'auto', starlake: 'auto' },
  });

  saveComfortSettings(clamped, store);
  const loaded = loadComfortSettings(store);
  expect(loaded).toEqual(clamped);
  expect(comfortUniforms.uMotionScale.value).toBeLessThan(0.5);

  // Reset global state back to defaults so other tests are unaffected.
  applyComfortSettings(DEFAULT_COMFORT);
  expect(comfortUniforms.uMotionScale.value).toBe(1);
});

test('world memory persists quiet traces and handles empty storage safely', () => {
  const store = makeFakeStorage();
  expect(loadWorldMemory(store).visited).toBe(false);
  patchWorldMemory({ visited: true, snowpeakCairn: 3, raingardenLamps: true }, store);
  const loaded = loadWorldMemory(store);
  expect(loaded.visited).toBe(true);
  expect(loaded.snowpeakCairn).toBe(3);
  expect(loaded.raingardenLamps).toBe(true);
});

test('world memory keeps the grassland time of day and the last world (M2), tolerating bad values', () => {
  const store = makeFakeStorage();
  expect(loadWorldMemory(store).grasslandDayPhase).toBeNull();
  expect(loadWorldMemory(store).lastWorld).toBeNull();
  patchWorldMemory({ grasslandDayPhase: 0.62, lastWorld: 'starlake' }, store);
  expect(loadWorldMemory(store).grasslandDayPhase).toBeCloseTo(0.62, 6);
  expect(loadWorldMemory(store).lastWorld).toBe('starlake');
  store.setItem('haer:memory:v1', JSON.stringify({ grasslandDayPhase: 1.25, lastWorld: 7 }));
  expect(loadWorldMemory(store).grasslandDayPhase).toBeCloseTo(0.25, 6);
  expect(loadWorldMemory(store).lastWorld).toBeNull();
  store.setItem('haer:memory:v1', JSON.stringify({ grasslandDayPhase: 'dusk' }));
  expect(loadWorldMemory(store).grasslandDayPhase).toBeNull();
});
