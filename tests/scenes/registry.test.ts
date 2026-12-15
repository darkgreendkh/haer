import { expect, test } from 'vitest';
import type { SceneFactory } from '../../src/core/GameScene';
import { WORLD_DIAL } from '../../src/scenes/interior/magicDoorState';
import { registerScenes } from '../../src/scenes/registry';

test('every dial world is registered', () => {
  const factories = new Map<string, SceneFactory>();
  registerScenes({ register: (id, factory) => { factories.set(id, factory); } });
  expect(WORLD_DIAL.map((w) => w.id)).toEqual(['seaside', 'starlake', 'raingarden', 'snowpeak']);
  for (const w of WORLD_DIAL) expect(factories.has(w.id), w.id).toBe(true);
});

test('registers grassland, interior and all four worlds; world factories load lazily', async () => {
  const factories = new Map<string, SceneFactory>();
  registerScenes({ register: (id, factory) => { factories.set(id, factory); } });

  expect(factories.has('grassland')).toBe(true);
  expect(factories.has('interior')).toBe(true);
  expect(factories.has('seaside')).toBe(true);
  expect(factories.has('starlake')).toBe(true);
  expect(factories.has('raingarden')).toBe(true);
  expect(factories.has('snowpeak')).toBe(true);

  const dialIds: string[] = WORLD_DIAL.map((w) => w.id);
  const worlds = [...factories.keys()].filter((id) => id !== 'grassland' && id !== 'interior');
  expect(worlds.length).toBeGreaterThanOrEqual(1);
  for (const id of worlds) {
    expect(dialIds, id).toContain(id);
    const made = factories.get(id)!();
    expect(made, id).toBeInstanceOf(Promise);
    const scene = await made;
    expect(scene.id).toBe(id);
  }
});
