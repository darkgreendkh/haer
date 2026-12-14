// @vitest-environment jsdom
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { DomFader } from '../../src/core/Fade';
import type { GameScene, SceneContext } from '../../src/core/GameScene';
import { SceneManager, type Fader } from '../../src/core/SceneManager';
import { Hud, LOADING_TEXT } from '../../src/ui/Hud';

test('loading layer sits above the fader', () => {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  const fader = new DomFader(document.body);
  void fader;
  const [, loading, faderEl] = Array.from(document.body.children) as HTMLElement[];
  expect(loading.textContent).toBe(''); // text is set by setLoading
  hud.setLoading(LOADING_TEXT);
  expect(Number(loading.style.zIndex)).toBeGreaterThan(Number(faderEl.style.zIndex));
});

test('boot: loading text is visible during load and hidden before fader.in; no fader.out on first entry', async () => {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  const loading = document.body.children[1] as HTMLElement;
  const events: string[] = [];
  const fader: Fader = {
    out: async () => { events.push('out'); },
    in: async () => { events.push(`in(loading=${loading.style.display})`); },
    showMessage: () => {},
  };
  const scene = {
    id: 's', scene: new THREE.Scene(), physics: {},
    load: async () => { events.push(`load(loading=${loading.style.display})`); },
    getSpawn: () => ({ position: new THREE.Vector3(), yaw: 0 }), update: () => {}, dispose: () => {},
  } as unknown as GameScene;
  const mgr = new SceneManager({
    fader, context: {} as SceneContext,
    onEnter: () => { hud.setLoading(null); },
    onSwap: () => {},
  });
  mgr.register('s', () => scene);
  hud.setLoading(LOADING_TEXT);
  await mgr.goTo('s');
  expect(events).toEqual(['load(loading=flex)', 'in(loading=none)']);
});
