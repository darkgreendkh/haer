import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { PostFX } from '../../src/render/PostFX';

/** Construction only touches size/pixel-ratio/tone-mapping on the renderer, so a stub works in node. */
function stubRenderer(cssW: number, cssH: number, pr: number) {
  return {
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 0,
    getPixelRatio: () => pr,
    getSize: (v: THREE.Vector2) => v.set(cssW, cssH),
  } as unknown as THREE.WebGLRenderer;
}

function internals(fx: PostFX) {
  return fx as unknown as { bloom: UnrealBloomPass; composer: EffectComposer };
}

test('bloom and composer buffers are sized at CSS x pixelRatio right after construction', () => {
  const fx = internals(new PostFX(stubRenderer(800, 600, 2), new THREE.PerspectiveCamera()));
  expect(fx.composer.renderTarget1.width).toBe(1600);
  expect(fx.composer.renderTarget1.height).toBe(1200);
  // UnrealBloomPass works at half the effective resolution.
  expect(fx.bloom.renderTargetBright.width).toBe(800);
  expect(fx.bloom.renderTargetBright.height).toBe(600);
});

test('setSize resizes bloom using the current renderer pixel ratio', () => {
  let pr = 2;
  const renderer = stubRenderer(800, 600, 2);
  (renderer as unknown as { getPixelRatio: () => number }).getPixelRatio = () => pr;
  const fx = new PostFX(renderer, new THREE.PerspectiveCamera());
  pr = 1;
  fx.setSize(1000, 500);
  expect(internals(fx).bloom.renderTargetBright.width).toBe(500);
  expect(internals(fx).composer.renderTarget1.width).toBe(1000);
});

test('constructor applies ACES tone mapping at exposure 1', () => {
  const renderer = stubRenderer(800, 600, 1);
  new PostFX(renderer, new THREE.PerspectiveCamera());
  expect(renderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
  expect(renderer.toneMappingExposure).toBe(1);
});

test('sceneTarget exposes composer.renderTarget1 and warmUp renders an empty scene', () => {
  const renderer = stubRenderer(800, 600, 1);
  const fx = new PostFX(renderer, new THREE.PerspectiveCamera());
  expect(fx.sceneTarget).toBe(internals(fx).composer.renderTarget1);
  let rendered = 0;
  internals(fx).composer.render = () => { rendered++; };
  fx.warmUp();
  expect(rendered).toBe(1);
});
