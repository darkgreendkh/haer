import * as THREE from 'three';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import { INTERIOR, PLAYER, PORTAL } from '../../src/config';
import type { GameScene } from '../../src/core/GameScene';
import { SceneManager, type Fader } from '../../src/core/SceneManager';
import { PhysicsWorld, initPhysics } from '../../src/physics/PhysicsWorld';
import { PlayerController } from '../../src/player/PlayerController';
import { PortalSystem, type PortalRenderer } from '../../src/portal/PortalSystem';
import { mapSpawn, portalMatrix } from '../../src/portal/portalMath';
import { InteriorScene } from '../../src/scenes/interior/InteriorScene';
import { magicDoorState } from '../../src/scenes/interior/magicDoorState';
import { SeasideScene } from '../../src/scenes/seaside/SeasideScene';
import { RaingardenScene } from '../../src/scenes/raingarden/RaingardenScene';
import { SnowpeakScene } from '../../src/scenes/snowpeak/SnowpeakScene';
import { StarlakeScene } from '../../src/scenes/starlake/StarlakeScene';
import { makeCtx } from '../helpers/worldChecks';

/** The worlds behind the magic door, by dial position. */
const WORLDS = [
  { dial: 0, id: 'seaside', make: (): GameScene => new SeasideScene() },
  { dial: 1, id: 'starlake', make: (): GameScene => new StarlakeScene() },
  { dial: 2, id: 'raingarden', make: (): GameScene => new RaingardenScene() },
  { dial: 3, id: 'snowpeak', make: (): GameScene => new SnowpeakScene() },
];

beforeAll(async () => {
  await initPhysics();
});

beforeEach(() => {
  magicDoorState.dial = 0;
});

function makeFakeFader(): Fader & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async out() { calls.push('out'); },
    async in() { calls.push('in'); },
    showMessage(text: string | null) { calls.push(`msg:${text}`); },
  };
}

function makeFakeRenderer(): PortalRenderer {
  let rt: THREE.WebGLRenderTarget | null = null;
  return {
    setRenderTarget(t) { rt = t; },
    getRenderTarget() { return rt; },
    render() {},
  };
}

function makeStubGrassland(): GameScene {
  const scene = new THREE.Scene();
  let physics!: PhysicsWorld;
  return {
    id: 'grassland',
    scene,
    get physics() { return physics; },
    async load() {
      physics = new PhysicsWorld();
      physics.addBox({ x: 0, y: -0.5, z: 0 }, { x: 50, y: 0.5, z: 50 });
    },
    getSpawn() { return { position: new THREE.Vector3(0, 0, 0), yaw: 0 }; },
    update() {},
    dispose() { physics?.dispose(); },
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

test.each(WORLDS)('walking from the hall through the magic door to the $id and back keeps the view continuous', async ({ dial, id, make }) => {
  magicDoorState.dial = dial;
  const camera = new THREE.PerspectiveCamera(70, 1.5, 0.1, 1000);
  const fader = makeFakeFader();
  const player = new PlayerController(camera);
  const portals = new PortalSystem(makeFakeRenderer());
  portals.setSize(800, 600, 1);

  let interiorLoads = 0;
  const preloadPromises: Promise<boolean>[] = [];

  let manager!: SceneManager;
  const context = makeCtx({
    camera,
    goTo: (id, spawnId) => { void manager.goTo(id, spawnId); },
    preload: (id) => { preloadPromises.push(manager.preload(id)); },
    isReady: (id) => manager.isReady(id),
    release: (id) => { manager.release(id); },
    has: (id) => manager.has(id),
  });

  manager = new SceneManager({
    fader,
    context,
    onEnter: (scene, spawn) => {
      player.attach(scene.physics, spawn);
      portals.resetCrossing(player.position);
    },
    onSwap: (scene, at, portalId) => {
      player.transfer(scene.physics, at, scene.getSpawn(portalId));
    },
  });

  manager.register('interior', () => {
    interiorLoads++;
    return new InteriorScene();
  });
  manager.register(id, make);

  await manager.goTo('interior');
  fader.calls.length = 0; // clear initial goTo fade calls

  const resident = (id: string) => manager.resident(id);
  const dt = 1 / 60;
  let elapsed = 0;

  // Step time past preloadDelay so interior triggers the world's preload
  const delaySteps = Math.ceil((PORTAL.preloadDelay + 0.2) / dt);
  for (let i = 0; i < delaySteps; i++) {
    elapsed += dt;
    manager.current!.update({ dt, elapsed, player: player.position, camera });
  }
  await Promise.all(preloadPromises);
  expect(manager.isReady(id)).toBe(true);

  // Move player in front of the magic door facing +X (yaw = -PI/2), tilt pitch slightly upward
  player.teleport(new THREE.Vector3(5.6, 0, -0.3), -Math.PI / 2);
  player.update(dt, { forward: 0, right: 0, run: false, jump: false }, { dx: 0, dy: -80 }, true);
  const initialPitch = player.pitch;
  expect(initialPitch).toBeGreaterThan(0.05);
  portals.resetCrossing(player.position);

  // Open the magic door and advance until fully open
  const hallDoor = manager.current!.interactables!.find((it) => it.prompt() === '推开门');
  expect(hallDoor).toBeDefined();
  hallDoor!.interact();

  const openSteps = Math.ceil((PORTAL.openTime + 0.1) / dt);
  for (let i = 0; i < openSteps; i++) {
    elapsed += dt;
    manager.current!.physics.step(dt);
    manager.current!.update({ dt, elapsed, player: player.position, camera });
    portals.updateRemote(manager.current!, { dt, elapsed, player: player.position, camera }, resident);
  }
  expect(manager.current!.portals![0].openness).toBe(1);

  // Walk straight through the magic door into the world
  const hallPortal = manager.current!.portals![0];
  const worldScene = manager.resident(id)!;
  const worldPortal = worldScene.portals![0];
  const matHtoW = portalMatrix(hallPortal.anchor, worldPortal.anchor, new THREE.Matrix4());

  let swappedToWorld = false;
  for (let i = 0; i < 180; i++) {
    elapsed += dt;
    player.update(dt, { forward: 1, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    manager.current!.physics.step(dt);

    const camBefore = camera.position.clone();
    const expectedAt = mapSpawn(player.position, player.yaw, hallPortal.anchor, worldPortal.anchor);
    const crossing = portals.checkCrossing(manager.current!, player.position, player.yaw, resident);
    if (crossing && manager.swap(crossing.sceneId, crossing.at, crossing.portalId)) {
      portals.resetCrossing(player.position);
      swappedToWorld = true;

      expect(manager.current!.id).toBe(id);
      const expectedCam = camBefore.clone().applyMatrix4(matHtoW);
      expect(camera.position.distanceTo(expectedCam)).toBeLessThan(1e-4);
      expect(player.pitch).toBeCloseTo(initialPitch, 6);
      expect(player.yaw).toBeCloseTo(expectedAt.yaw, 6);

      const groundY = manager.current!.physics.castRayDown(player.position.x, player.position.z, player.position.y + 1);
      expect(groundY).not.toBeNull();
      expect(Math.abs(player.position.y - groundY!)).toBeLessThan(0.1);
      break;
    }

    manager.current!.update({ dt, elapsed, player: player.position, camera });
    portals.updateRemote(manager.current!, { dt, elapsed, player: player.position, camera }, resident);
  }
  expect(swappedToWorld).toBe(true);

  // Walk a short distance into the world, then turn around (yaw = PI, facing +Z) and walk back through return door
  for (let i = 0; i < 20; i++) {
    elapsed += dt;
    player.update(dt, { forward: 1, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    manager.current!.physics.step(dt);
    portals.checkCrossing(manager.current!, player.position, player.yaw, resident);
    manager.current!.update({ dt, elapsed, player: player.position, camera });
    portals.updateRemote(manager.current!, { dt, elapsed, player: player.position, camera }, resident);
  }

  // Turn 180 deg via mouse input so pitch stays intact
  const turnDx = -Math.PI / PLAYER.mouseSensitivity;
  player.update(dt, { forward: 0, right: 0, run: false, jump: false }, { dx: turnDx, dy: 0 }, true);
  manager.current!.physics.step(dt);

  let swappedBack = false;
  for (let i = 0; i < 180; i++) {
    elapsed += dt;
    player.update(dt, { forward: 1, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    manager.current!.physics.step(dt);
    const crossing = portals.checkCrossing(manager.current!, player.position, player.yaw, resident);
    if (crossing && manager.swap(crossing.sceneId, crossing.at, crossing.portalId)) {
      portals.resetCrossing(player.position);
      swappedBack = true;
      break;
    }
    manager.current!.update({ dt, elapsed, player: player.position, camera });
    portals.updateRemote(manager.current!, { dt, elapsed, player: player.position, camera }, resident);
  }

  expect(swappedBack).toBe(true);
  expect(manager.current!.id).toBe('interior');
  expect(player.position.x).toBeLessThan(7.35);
  expect(player.position.x).toBeGreaterThan(5.0);
  expect(player.pitch).toBeCloseTo(initialPitch, 6);
  expect(fader.calls).toEqual([]); // zero fades throughout the entire round trip
  expect(interiorLoads).toBe(1);

  player.detach();
  portals.dispose();
  manager.release(id);
  manager.current?.dispose();
});

test.each(WORLDS)('leaving the castle by the front door releases the interior and the preloaded $id', async ({ dial, id, make }) => {
  magicDoorState.dial = dial;
  const camera = new THREE.PerspectiveCamera(70, 1.5, 0.1, 1000);
  const fader = makeFakeFader();
  const player = new PlayerController(camera);

  let interiorLoads = 0;
  let worldLoads = 0;
  const preloadPromises: Promise<boolean>[] = [];
  const goToPromises: Promise<boolean>[] = [];

  let manager!: SceneManager;
  const context = makeCtx({
    camera,
    goTo: (id, spawnId) => { goToPromises.push(manager.goTo(id, spawnId)); },
    preload: (id) => { preloadPromises.push(manager.preload(id)); },
    isReady: (id) => manager.isReady(id),
    release: (id) => { manager.release(id); },
    has: (id) => manager.has(id),
  });

  manager = new SceneManager({
    fader,
    context,
    onEnter: (scene, spawn) => {
      player.attach(scene.physics, spawn);
    },
    onSwap: (scene, at, portalId) => {
      player.transfer(scene.physics, at, scene.getSpawn(portalId));
    },
  });

  manager.register('grassland', () => makeStubGrassland());
  manager.register('interior', () => {
    interiorLoads++;
    return new InteriorScene();
  });
  manager.register(id, () => {
    worldLoads++;
    return make();
  });

  await manager.goTo('interior');
  const firstInterior = manager.resident('interior')!;

  const dt = 1 / 60;
  let elapsed = 0;
  for (let i = 0; i < Math.ceil((PORTAL.preloadDelay + 0.2) / dt); i++) {
    elapsed += dt;
    manager.current!.update({ dt, elapsed, player: player.position, camera });
  }
  await Promise.all(preloadPromises);
  preloadPromises.length = 0;

  const firstWorld = manager.resident(id)!;
  expect(firstWorld).not.toBeNull();
  expect(worldLoads).toBe(1);

  // Exit via the inside front door
  const frontDoor = manager.current!.interactables!.find((it) => it.prompt() === '出门');
  expect(frontDoor).toBeDefined();
  frontDoor!.interact();
  for (let i = 0; i < Math.ceil((INTERIOR.doorSwingTime + 0.2) / dt); i++) {
    elapsed += dt;
    manager.current!.update({ dt, elapsed, player: player.position, camera });
  }
  await Promise.all(goToPromises);
  await flushMicrotasks();

  expect(manager.current!.id).toBe('grassland');
  expect(firstInterior.physics.disposed).toBe(true);
  expect(firstWorld.physics.disposed).toBe(true);
  expect(manager.resident('interior')).toBeNull();
  expect(manager.resident(id)).toBeNull();

  // Re-enter the castle: interior loads fresh, the dial is kept, the world preloads again after 0.8 s
  await manager.goTo('interior');
  expect(interiorLoads).toBe(2);
  expect(magicDoorState.dial).toBe(dial);
  for (let i = 0; i < Math.ceil((PORTAL.preloadDelay + 0.2) / dt); i++) {
    elapsed += dt;
    manager.current!.update({ dt, elapsed, player: player.position, camera });
  }
  await Promise.all(preloadPromises);
  expect(worldLoads).toBe(2);
  expect(manager.isReady(id)).toBe(true);

  player.detach();
  manager.release(id);
  manager.current?.dispose();
});
