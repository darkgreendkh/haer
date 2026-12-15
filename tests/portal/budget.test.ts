import { beforeAll, expect, test } from 'vitest';
import { initPhysics } from '../../src/physics/PhysicsWorld';
import { InteriorScene } from '../../src/scenes/interior/InteriorScene';
import { WORLD_DIAL } from '../../src/scenes/interior/magicDoorState';
import { registerScenes } from '../../src/scenes/registry';
import type { GameScene, SceneFactory } from '../../src/core/GameScene';
import { makeCtx, sceneBudget } from '../helpers/worldChecks';

beforeAll(async () => {
  await initPhysics();
});

/** Plan 5 global constraint: with the magic door open, the hall plus the world behind it draw at most this many meshes. */
const OPEN_DOOR_DRAW_CALLS = 440;

test('the hall plus any world stays within the open-door draw-call budget', async () => {
  const factories = new Map<string, SceneFactory>();
  registerScenes({ register: (id, factory) => { factories.set(id, factory); } });

  const hall: GameScene = new InteriorScene();
  await hall.load(makeCtx());
  const hallCalls = sceneBudget(hall.scene).drawCalls;

  const report: string[] = [];
  for (const w of WORLD_DIAL) {
    const world = await factories.get(w.id)!();
    await world.load(makeCtx());
    const calls = sceneBudget(world.scene).drawCalls;
    report.push(`${w.id}: hall ${hallCalls} + world ${calls} = ${hallCalls + calls}`);
    expect(hallCalls + calls, report.join('; ')).toBeLessThanOrEqual(OPEN_DOOR_DRAW_CALLS);
    world.dispose();
  }
  hall.dispose();
});
