import * as THREE from 'three';
import { beforeAll, expect, test, vi } from 'vitest';
import { PORTAL } from '../../../src/config';
import type { SceneContext } from '../../../src/core/GameScene';
import type { Interactable } from '../../../src/interact/Interactable';
import { initPhysics, type PhysicsWorld } from '../../../src/physics/PhysicsWorld';
import { PlayerController } from '../../../src/player/PlayerController';
import type { RoomBuild } from '../../../src/scenes/RoomBuild';
import { WorldScene } from '../../../src/scenes/world/WorldScene';
import { addHeightfield, buildHeightMesh } from '../../../src/scenes/world/terrain';
import { expectDisposesEverything, lightSnapshot, makeCtx, sceneBudget } from '../../helpers/worldChecks';

beforeAll(async () => {
  await initPhysics();
});

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);
const KEY_DIR = new THREE.Vector3(0.5, 1, 0.3).normalize();

/** A flat 60 m square with one return door 10 m from the centre (in front for rotY 0, behind for rotY PI). */
class TestWorld extends WorldScene {
  readonly id = 'testworld';
  key?: THREE.DirectionalLight;

  constructor(private readonly rotY = 0, private readonly extra?: RoomBuild) {
    super();
  }

  protected async build(ctx: SceneContext, physics: PhysicsWorld): Promise<void> {
    const flat = () => 0;
    this.scene.add(buildHeightMesh({ heightAt: flat, size: 60, samples: 9, name: 'test-ground', colorAt: () => 0x88aa66 }));
    addHeightfield(physics, flat, 60, 9);
    await ctx.yieldFrame();
    this.key = this.addKeyLight({ color: 0xffffff, intensity: 3, direction: KEY_DIR.clone() });
    this.addReturnDoor({
      anchor: { position: [0, 0, this.rotY === 0 ? 10 : -10], rotY: this.rotY },
      gemColor: 0x3fa7a0,
      spill: { color: 0xfff2dc, maxIntensity: 3 },
    });
    if (this.extra) this.addBuild(this.extra);
    this.places = { lake: [[0, 0, 8.5], [5, 0, 0], [10, 0, -5]] };
    this.stillTarget = new THREE.Vector3(0, 1.6, 0);
  }
}

function frame(elapsed: number, player: THREE.Vector3) {
  return { dt: 1 / 60, elapsed, player, camera };
}

test('the spawn stands 1.5 m outside the return door facing away from it', async () => {
  const a = new TestWorld(0);
  await a.load(makeCtx());
  const sa = a.getSpawn('magic-door');
  expect(sa.position.distanceTo(new THREE.Vector3(0, 0, 8.5))).toBeLessThan(1e-9);
  expect(sa.yaw).toBe(0);
  expect(a.getSpawn().position.equals(sa.position)).toBe(true);
  a.dispose();

  const b = new TestWorld(Math.PI);
  await b.load(makeCtx());
  const sb = b.getSpawn('magic-door');
  expect(sb.position.distanceTo(new THREE.Vector3(0, 0, -8.5))).toBeLessThan(1e-9);
  expect(sb.yaw).toBe(Math.PI);
  const pose = b.stillPose();
  expect(pose.eye.distanceTo(new THREE.Vector3(0, 1.6, -8.5))).toBeLessThan(1e-9);
  expect(pose.target.equals(new THREE.Vector3(0, 1.6, 0))).toBe(true);
  expect(pose.feet.equals(sb.position)).toBe(true);
  b.dispose();
});

test('getSpawn before load throws', () => {
  expect(() => new TestWorld().getSpawn()).toThrow();
  expect(() => new TestWorld().physics).toThrow();
});

test('the first update asks for the interior once', async () => {
  const preloaded: string[] = [];
  const world = new TestWorld();
  await world.load(makeCtx({ preload: (id) => preloaded.push(id) }));
  const pos = world.getSpawn().position.clone();
  world.update(frame(1 / 60, pos));
  world.update(frame(2 / 60, pos));
  expect(preloaded).toEqual(['interior']);
  world.dispose();
});

test('the return door leads to the interior and opens only when it is ready', async () => {
  let ready = false;
  const world = new TestWorld();
  await world.load(makeCtx({ isReady: (id) => id === 'interior' && ready }));
  expect(world.portals).toHaveLength(1);
  const door = world.portals[0];
  expect(door.id).toBe('magic-door');
  expect(door.link()).toEqual({ sceneId: 'interior', portalId: 'magic-door' });

  const item = world.interactables.find((it) => it.prompt() === '城堡那边正在准备…');
  expect(item).toBeDefined();
  item!.interact();
  expect(door.openness).toBe(0);

  ready = true;
  expect(item!.prompt()).toBe('推开门');
  item!.interact();
  const pos = world.getSpawn().position.clone();
  world.update(frame(1, pos));
  expect(door.openness).toBeGreaterThan(0);
  world.dispose();
});

test('the spill light follows the door by intensity only', async () => {
  const world = new TestWorld();
  await world.load(makeCtx({ isReady: () => true }));
  const spill = world.scene.getObjectByName('return-door-light') as THREE.PointLight;
  expect(spill.isPointLight).toBe(true);
  expect(spill.castShadow).toBe(false);
  expect(spill.intensity).toBe(0);
  const before = lightSnapshot(world.scene);

  world.interactables.find((it) => it.prompt() === '推开门')!.interact();
  const pos = world.getSpawn().position.clone();
  const steps = Math.ceil((PORTAL.openTime + 0.1) * 60);
  for (let i = 1; i <= steps; i++) world.update(frame(i / 60, pos));

  expect(world.portals[0].openness).toBe(1);
  expect(spill.intensity).toBe(3);
  expect(lightSnapshot(world.scene)).toEqual(before);
  world.dispose();
});

test('the lintel gem sits above the door, just proud of the wall, whichever way the door faces', async () => {
  const world = new TestWorld(Math.PI);
  await world.load(makeCtx());
  world.scene.updateMatrixWorld(true);
  const gem = world.scene.getObjectByName('return-door-gem') as THREE.Mesh;
  const p = gem.getWorldPosition(new THREE.Vector3());
  expect(p.distanceTo(new THREE.Vector3(0, PORTAL.doorHeight + 0.32, -10 + PORTAL.wallDepth + 0.06))).toBeLessThan(1e-9);
  expect((gem.material as THREE.MeshBasicMaterial).color.getHex()).toBe(0x3fa7a0);
  world.dispose();
});

test('exactly one shadow-casting light, and it follows the player', async () => {
  const world = new TestWorld();
  await world.load(makeCtx());
  expect(sceneBudget(world.scene).shadowLights).toBe(1);
  const key = world.key!;
  expect(key.castShadow).toBe(true);

  const player = new THREE.Vector3(12, 0, -7);
  world.update(frame(1 / 60, player));
  expect(key.target.position.distanceTo(player)).toBeLessThan(0.2);
  const toLight = key.position.clone().sub(key.target.position).normalize();
  expect(toLight.dot(KEY_DIR)).toBeCloseTo(1, 6);
  world.dispose();
});

test('addBuild wires interactables, colliders, updates and disposal', async () => {
  const group = new THREE.Group();
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  group.add(crate);
  const lamp = new THREE.PointLight(0xffffff, 1);
  const item: Interactable = { object: crate, prompt: () => '摸一下', interact: () => {} };
  const build: RoomBuild = {
    group,
    interactables: [item],
    lights: [lamp],
    colliders: [{ center: [3, 1, 0], size: [2, 2, 2] }],
    update: vi.fn(),
    dispose: vi.fn(),
  };
  const world = new TestWorld(0, build);
  await world.load(makeCtx());

  expect(group.parent).toBe(world.scene);
  expect(lamp.parent).toBe(world.scene);
  expect(world.interactables).toContain(item);
  expect(world.physics.castRayDown(3, 0, 5)).toBeCloseTo(2, 3);

  world.update(frame(0.5, world.getSpawn().position.clone()));
  expect(build.update).toHaveBeenCalledWith(1 / 60, 0.5);

  world.dispose();
  expect(build.dispose).toHaveBeenCalledTimes(1);
});

test('__goPlace teleports to the end of a place path', async () => {
  const world = new TestWorld();
  await world.load(makeCtx());
  const player = new PlayerController(camera);
  player.attach(world.physics, world.getSpawn());

  const hooks = world.debugHooks(player);
  expect(hooks.__player).toBe(player);
  const goPlace = hooks.__goPlace as (name: string) => unknown;
  expect(goPlace('lake')).toEqual([10, 0, -5]);
  expect(player.position.distanceTo(new THREE.Vector3(10, 0, -5))).toBeLessThan(1e-6);
  expect(goPlace('nowhere')).toBeNull();

  player.detach();
  world.dispose();
});

test('dispose frees everything', async () => {
  const world = new TestWorld();
  await world.load(makeCtx());
  expectDisposesEverything(world);
});
