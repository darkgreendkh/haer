import { describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { SceneManager, type Fader } from '../../src/core/SceneManager';
import type { GameScene, SceneContext, SpawnPoint } from '../../src/core/GameScene';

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
    onSwap: (s) => { log.push(`swap:${s.id}`); },
    onLeave: (s) => { log.push(`leave:${s.id}`); },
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
    expect(log).toEqual(['leave:a', 'out', 'dispose:a', 'load:b', 'enter:b', 'in']);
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
      onSwap: () => {},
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
      onSwap: () => {},
    });
    mgr.register('a', () => scene);
    await mgr.goTo('a', 'castle-exit');
    expect(loadSpawnIds).toEqual(['castle-exit']);
    expect(getSpawnIds).toEqual(['castle-exit']);
  });
});

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setupMulti(deferredIds: string[] = []) {
  const faderCalls: string[] = [];
  const faderMessages: Array<string | null> = [];
  const onSwapCalls: Array<[string, SpawnPoint, string]> = [];
  const factoryCount = new Map<string, number>();
  const disposeCount = new Map<string, number>();
  const pendingLoads = new Map<string, Deferred[]>();
  const nextError = new Map<string, Error>();

  const fader: Fader = {
    out: async () => { faderCalls.push('out'); },
    in: async () => { faderCalls.push('in'); },
    showMessage: (t) => { faderMessages.push(t); },
  };

  const makeScene = (id: string): GameScene => {
    factoryCount.set(id, (factoryCount.get(id) ?? 0) + 1);
    return {
      id,
      scene: new THREE.Scene(),
      physics: {} as GameScene['physics'],
      load: async () => {
        const err = nextError.get(id);
        if (err) {
          nextError.delete(id);
          throw err;
        }
        if (deferredIds.includes(id)) {
          const d = deferred();
          const list = pendingLoads.get(id) ?? [];
          list.push(d);
          pendingLoads.set(id, list);
          await d.promise;
        }
      },
      getSpawn: () => ({ position: new THREE.Vector3(), yaw: 0 }),
      update: () => {},
      dispose: () => { disposeCount.set(id, (disposeCount.get(id) ?? 0) + 1); },
    };
  };

  const manager = new SceneManager({
    fader,
    context: {} as SceneContext,
    onEnter: () => {},
    onSwap: (scene, at, portalId) => { onSwapCalls.push([scene.id, at, portalId]); },
  });

  for (const id of ['room', 'w', 'x', 'field']) {
    manager.register(id, () => makeScene(id));
  }

  return {
    manager,
    fader: { calls: faderCalls, messages: faderMessages },
    onSwapCalls,
    factoryCalls: (id: string) => factoryCount.get(id) ?? 0,
    disposed: (id: string) => disposeCount.get(id) ?? 0,
    resolveLoad: (id: string) => { pendingLoads.get(id)?.shift()?.resolve(); },
    rejectLoad: (id: string, err: Error) => {
      const d = pendingLoads.get(id)?.shift();
      if (d) d.reject(err);
      else nextError.set(id, err);
    },
    flush: () => new Promise<void>((r) => setTimeout(r, 0)),
    makeScene,
  };
}

describe('SceneManager multi-scene residency', () => {
  test('preload loads in the background without fading and shares one load', async () => {
    const { manager, factoryCalls, fader } = setupMulti();
    const [a, b] = [manager.preload('w'), manager.preload('w')];
    expect(await a).toBe(true);
    expect(await b).toBe(true);
    expect(factoryCalls('w')).toBe(1);
    expect(fader.calls).toEqual([]);
    expect(manager.isReady('w')).toBe(true);
    expect(manager.current?.id).not.toBe('w');
  });

  test('swap enters a ready scene without fading and keeps the old one resident', async () => {
    const { manager, fader, onSwapCalls } = setupMulti();
    await manager.goTo('room');
    fader.calls.length = 0;
    await manager.preload('w');
    const at: SpawnPoint = { position: new THREE.Vector3(1, 2, 3), yaw: 0.5 };
    expect(manager.swap('w', at, 'magic-door')).toBe(true);
    expect(manager.current?.id).toBe('w');
    expect(manager.resident('room')).not.toBeNull();
    expect(onSwapCalls).toEqual([['w', at, 'magic-door']]);
    expect(fader.calls).toEqual([]);
  });

  test('swap refuses a scene that is not ready, and refuses while busy', async () => {
    const { manager, resolveLoad, flush } = setupMulti(['field']);
    await manager.goTo('room');
    const at: SpawnPoint = { position: new THREE.Vector3(), yaw: 0 };
    expect(manager.swap('w', at, 'magic-door')).toBe(false);
    await manager.preload('w');
    const goPromise = manager.goTo('field');
    expect(manager.busy).toBe(true);
    expect(manager.swap('w', at, 'magic-door')).toBe(false);
    await flush();
    resolveLoad('field');
    await goPromise;
  });

  test('a scene released while loading is disposed when its load ends and never becomes ready', async () => {
    const { manager, resolveLoad, disposed } = setupMulti(['w']);
    const p = manager.preload('w');
    manager.release('w');
    resolveLoad('w');
    expect(await p).toBe(false);
    expect(disposed('w')).toBe(1);
    expect(manager.isReady('w')).toBe(false);
  });

  test('release never disposes the current scene', async () => {
    const { manager, disposed } = setupMulti();
    await manager.goTo('room');
    manager.release('room');
    expect(manager.current?.id).toBe('room');
    expect(disposed('room')).toBe(0);
    expect(manager.isReady('room')).toBe(true);
  });

  test('goTo disposes every other resident scene, including one still loading', async () => {
    const { manager, disposed, resolveLoad, flush } = setupMulti(['x']);
    await manager.goTo('room');
    await manager.preload('w');
    const pendingX = manager.preload('x');
    await manager.goTo('field');
    expect(disposed('room')).toBe(1);
    expect(disposed('w')).toBe(1);
    resolveLoad('x');
    expect(await pendingX).toBe(false);
    await flush();
    expect(disposed('x')).toBe(1);
  });

  test('goTo enters a ready resident scene without loading it again', async () => {
    const { manager, factoryCalls } = setupMulti();
    await manager.goTo('room');
    await manager.preload('w');
    await manager.goTo('w');
    expect(factoryCalls('w')).toBe(1);
    expect(manager.current?.id).toBe('w');
  });

  test('a failed preload logs once, keeps nothing resident and shows no fader message', async () => {
    const { manager, rejectLoad, fader } = setupMulti();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      rejectLoad('w', new Error('boom'));
      expect(await manager.preload('w')).toBe(false);
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(fader.messages).toEqual([]);
      expect(manager.isReady('w')).toBe(false);
      expect(await manager.preload('w')).toBe(true);
      expect(manager.isReady('w')).toBe(true);
    } finally {
      consoleError.mockRestore();
    }
  });

  test('async factories are awaited', async () => {
    const { manager, makeScene } = setupMulti();
    manager.register('async-scene', async () => {
      await Promise.resolve();
      return makeScene('async-scene');
    });
    expect(await manager.preload('async-scene')).toBe(true);
    expect(manager.isReady('async-scene')).toBe(true);
    expect(manager.resident('async-scene')?.id).toBe('async-scene');
  });
});
