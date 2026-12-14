import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { SceneManager, type Fader } from '../../src/core/SceneManager';
import type { GameScene, SceneContext } from '../../src/core/GameScene';

function setup(failLoadOf?: string) {
  const log: string[] = [];
  const messages: Array<string | null> = [];
  const fader: Fader = {
    out: async () => { log.push('out'); },
    in: async () => { log.push('in'); },
    showMessage: (t) => { messages.push(t); },
  };
  const make = (id: string): GameScene => ({
    id,
    scene: new THREE.Scene(),
    physics: {} as GameScene['physics'],
    load: async () => {
      log.push(`load:${id}`);
      if (id === failLoadOf) throw new Error('boom');
    },
    getSpawn: () => ({ position: new THREE.Vector3(), yaw: 0 }),
    update: () => {},
    dispose: () => { log.push(`dispose:${id}`); },
  });
  const mgr = new SceneManager({
    fader,
    context: {} as SceneContext,
    onEnter: (s) => { log.push(`enter:${s.id}`); },
  });
  mgr.register('a', () => make('a'));
  mgr.register('b', () => make('b'));
  return { mgr, log, messages };
}

describe('SceneManager', () => {
  test('goTo runs fade-out, dispose, load, enter, fade-in in order', async () => {
    const { mgr, log } = setup();
    await mgr.goTo('a');
    log.length = 0;
    expect(await mgr.goTo('b')).toBe(true);
    expect(log).toEqual(['out', 'dispose:a', 'load:b', 'enter:b', 'in']);
    expect(mgr.current?.id).toBe('b');
  });

  test('second goTo while busy returns false and does not load twice', async () => {
    const { mgr, log } = setup();
    await mgr.goTo('a');
    const results = await Promise.all([mgr.goTo('b'), mgr.goTo('b')]);
    expect(results).toEqual([true, false]);
    expect(log.filter((l) => l === 'load:b')).toHaveLength(1);
  });

  test('unknown id throws', async () => {
    const { mgr } = setup();
    await expect(mgr.goTo('nope')).rejects.toThrow('Unknown scene: nope');
  });

  test('load failure shows message and resets state', async () => {
    const { mgr, messages } = setup('b');
    await mgr.goTo('a');
    await expect(mgr.goTo('b')).rejects.toThrow('boom');
    expect(messages).toContain('场景加载失败，请刷新页面重试');
    expect(mgr.current).toBeNull();
    expect(mgr.busy).toBe(false);
  });

  test('first goTo with no current scene skips dispose', async () => {
    const { mgr, log } = setup();
    await mgr.goTo('a');
    expect(log.some((l) => l.startsWith('dispose'))).toBe(false);
  });

  test('failed load disposes the half-loaded scene once and rethrows original error', async () => {
    const { mgr, log } = setup('b');
    await mgr.goTo('a');
    await expect(mgr.goTo('b')).rejects.toThrow('boom');
    expect(log.filter((l) => l === 'dispose:b')).toHaveLength(1);
  });

  test('fader.out failure keeps old scene (not leaked) and resets busy', async () => {
    const log: string[] = [];
    const old = { id: 'old', scene: new THREE.Scene(), physics: {}, load: async () => {},
      getSpawn: () => ({ position: new THREE.Vector3(), yaw: 0 }), update: () => {},
      dispose: () => { log.push('dispose:old'); } } as unknown as GameScene;
    let calls = 0;
    const m2 = new SceneManager({
      fader: { out: async () => { if (++calls === 1) throw new Error('out-fail'); }, in: async () => {}, showMessage: () => {} },
      context: {} as SceneContext,
      onEnter: () => {},
    });
    m2.register('old', () => old);
    m2.register('b', () => old);
    await m2.goTo('old');
    await expect(m2.goTo('b')).rejects.toThrow('out-fail');
    expect(m2.current).toBe(old);
    expect(log).toEqual([]);
    expect(m2.busy).toBe(false);
  });

  test('the first goTo (no current scene) skips fader.out', async () => {
    const { mgr, log } = setup();
    await mgr.goTo('a');
    expect(log).toEqual(['load:a', 'enter:a', 'in']);
  });

  test('goTo passes the spawn id to load and to getSpawn', async () => {
    const loadSpawnIds: Array<string | undefined> = [];
    const getSpawnIds: Array<string | undefined> = [];
    const scene: GameScene = {
      id: 'a',
      scene: new THREE.Scene(),
      physics: {} as GameScene['physics'],
      load: async (_ctx, spawnId) => { loadSpawnIds.push(spawnId); },
      getSpawn: (spawnId) => {
        getSpawnIds.push(spawnId);
        return { position: new THREE.Vector3(), yaw: 0 };
      },
      update: () => {},
      dispose: () => {},
    };
    const mgr = new SceneManager({
      fader: { out: async () => {}, in: async () => {}, showMessage: () => {} },
      context: {} as SceneContext,
      onEnter: () => {},
    });
    mgr.register('a', () => scene);
    await mgr.goTo('a', 'castle-exit');
    expect(loadSpawnIds).toEqual(['castle-exit']);
    expect(getSpawnIds).toEqual(['castle-exit']);
  });
});
