import type { GameScene, SceneFactory } from '../core/GameScene';
import { GrasslandScene } from './grassland/GrasslandScene';
import { InteriorScene } from './interior/InteriorScene';

/** The worlds behind the magic door (ids as in WORLD_DIAL), each loaded on demand as its own chunk. */
const WORLDS: Record<string, () => Promise<GameScene>> = {
  seaside: async () => new (await import('./seaside/SeasideScene')).SeasideScene(),
  starlake: async () => new (await import('./starlake/StarlakeScene')).StarlakeScene(),
  raingarden: async () => new (await import('./raingarden/RaingardenScene')).RaingardenScene(),
  snowpeak: async () => new (await import('./snowpeak/SnowpeakScene')).SnowpeakScene(),
};

/** Registers every scene: the grassland and the castle interior up front, the worlds lazily. */
export function registerScenes(manager: { register(id: string, factory: SceneFactory): void }): void {
  manager.register('grassland', () => new GrasslandScene());
  manager.register('interior', () => new InteriorScene());
  for (const [id, load] of Object.entries(WORLDS)) manager.register(id, load);
}
