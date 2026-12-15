import * as THREE from 'three';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import { PORTAL } from '../../../src/config';
import type { SceneContext } from '../../../src/core/GameScene';
import { PhysicsWorld, initPhysics } from '../../../src/physics/PhysicsWorld';
import { createHall } from '../../../src/scenes/interior/hall';
import { createLayout } from '../../../src/scenes/interior/layout';
import { createMagicDoor } from '../../../src/scenes/interior/magicDoor';
import { WORLD_DIAL, magicDoorState } from '../../../src/scenes/interior/magicDoorState';

beforeAll(async () => {
  await initPhysics();
});

beforeEach(() => {
  magicDoorState.dial = 0;
});

function makeRecordingCtx(registered: string[]) {
  const hasSet = new Set(registered);
  const readySet = new Set<string>();
  const preloaded: string[] = [];
  const released: string[] = [];
  const ctx: SceneContext = {
    renderer: {} as THREE.WebGLRenderer,
    camera: new THREE.PerspectiveCamera(),
    renderTarget: null,
    goTo: () => {},
    preload: (id) => { preloaded.push(id); },
    isReady: (id) => readySet.has(id),
    release: (id) => {
      released.push(id);
      readySet.delete(id);
    },
    has: (id) => hasSet.has(id),
    yieldFrame: () => Promise.resolve(),
  };
  return { ctx, preloaded, released, readySet };
}

function lightSnapshot(root: THREE.Object3D): Array<[string, boolean]> {
  const out: Array<[string, boolean]> = [];
  root.traverse((o) => {
    if ((o as THREE.Light).isLight) out.push([o.type, o.visible]);
  });
  return out;
}

test('turning the dial releases the old world and preloads the new one only after the dial rests', () => {
  const layout = createLayout();
  const physics = new PhysicsWorld();
  const { ctx, preloaded, released } = makeRecordingCtx(['seaside', 'raingarden']);
  const magic = createMagicDoor(layout, ctx, physics);
  const farPlayer = new THREE.Vector3(0, 0, 0);

  // Rest on dial 0 for > preloadDelay -> preloads 'seaside' once
  magic.update(PORTAL.preloadDelay + 0.1, farPlayer);
  magic.update(0.5, farPlayer);
  expect(preloaded).toEqual(['seaside']);
  expect(released).toEqual([]);

  // Turn to dial 1 ('starlake', not registered) -> releases 'seaside' immediately
  magicDoorState.dial = 1;
  magic.update(0.3, farPlayer);
  expect(released).toEqual(['seaside']);
  expect(preloaded).toEqual(['seaside']);

  // Within 0.5 s turn to dial 2 ('raingarden', registered) -> no duplicate release, no preload yet
  magicDoorState.dial = 2;
  magic.update(0.4, farPlayer);
  expect(released).toEqual(['seaside']);
  expect(preloaded).toEqual(['seaside']);

  // Rest past preloadDelay -> preloads 'raingarden'
  magic.update(PORTAL.preloadDelay + 0.1, farPlayer);
  expect(preloaded).toEqual(['seaside', 'raingarden']);

  // Turn to unregistered dial 3 ('snowpeak') -> releases 'raingarden', never preloads 'snowpeak'
  magicDoorState.dial = 3;
  magic.update(0.1, farPlayer);
  magic.update(PORTAL.preloadDelay + 0.5, farPlayer);
  expect(released).toEqual(['seaside', 'raingarden']);
  expect(preloaded).toEqual(['seaside', 'raingarden']);

  magic.dispose();
  physics.dispose();
});

test("the magic door links to the dial's world only when that world is registered", () => {
  const layout = createLayout();
  const physics = new PhysicsWorld();
  const { ctx } = makeRecordingCtx(['seaside']);
  const magic = createMagicDoor(layout, ctx, physics);

  magicDoorState.dial = 0;
  expect(magic.door.link()).toEqual({ sceneId: 'seaside', portalId: 'magic-door' });

  magicDoorState.dial = 1;
  expect(magic.door.link()).toBeNull();

  magic.dispose();
  physics.dispose();
});

test('a magic door leading nowhere shows no prompt and does not open', () => {
  const layout = createLayout();
  const physics = new PhysicsWorld();
  const { ctx, readySet } = makeRecordingCtx([]);
  readySet.add('seaside');
  const magic = createMagicDoor(layout, ctx, physics);
  const farPlayer = new THREE.Vector3(0, 0, 0);

  expect(magic.door.link()).toBeNull();
  expect(magic.door.interactable.prompt()).toBeNull();
  magic.door.interactable.interact();
  magic.update(PORTAL.openTime + 0.05, farPlayer);
  expect(magic.door.openness).toBe(0);

  magic.dispose();
  physics.dispose();
});

test('the dial is locked while the magic door is open', () => {
  const layout = createLayout();
  let doorOpen = false;
  const hall = createHall(layout, { isOpen: () => doorOpen, worldReady: () => true });
  const dial = hall.interactables.find((it) => it.prompt() === '转动转盘');
  expect(dial).toBeDefined();

  doorOpen = true;
  expect(dial!.prompt()).toBe('先关上门');
  dial!.interact();
  expect(magicDoorState.dial).toBe(0);

  doorOpen = false;
  expect(dial!.prompt()).toBe('转动转盘');
  dial!.interact();
  expect(magicDoorState.dial).toBe(1);

  hall.dispose();
});

test('light from the doorway follows the door by intensity only', () => {
  const layout = createLayout();
  const physics = new PhysicsWorld();
  const { ctx, readySet } = makeRecordingCtx(['seaside']);
  readySet.add('seaside');
  const magic = createMagicDoor(layout, ctx, physics);
  const scene = new THREE.Scene();
  scene.add(magic.door.group);
  const farPlayer = new THREE.Vector3(0, 0, 0);

  let doorLight: THREE.PointLight | undefined;
  scene.traverse((o) => {
    if ((o as THREE.PointLight).isPointLight) doorLight = o as THREE.PointLight;
  });
  expect(doorLight).toBeDefined();
  expect(doorLight!.castShadow).toBe(false);
  expect(doorLight!.intensity).toBe(0);

  const before = lightSnapshot(scene);
  magic.door.interactable.interact();
  magic.update(PORTAL.openTime + 0.05, farPlayer);

  expect(lightSnapshot(scene)).toEqual(before);
  expect(doorLight!.intensity).toBeCloseTo(3, 4);

  // Confirm WORLD_DIAL still has seaside at 0
  expect(WORLD_DIAL[0].id).toBe('seaside');

  magic.dispose();
  physics.dispose();
});
