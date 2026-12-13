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
});
