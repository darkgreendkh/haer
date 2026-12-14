import * as THREE from 'three';
import { beforeAll, expect, test, vi } from 'vitest';
import { INTERIOR, PLAYER } from '../../../src/config';
import type { SceneContext } from '../../../src/core/GameScene';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import { PlayerController } from '../../../src/player/PlayerController';
import { InteriorScene } from '../../../src/scenes/interior/InteriorScene';
import { createLayout, type RoomId } from '../../../src/scenes/interior/layout';

beforeAll(async () => {
  await initPhysics();
});

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);

function makeCtx(goTo: (id: string, spawnId?: string) => void = () => {}): SceneContext {
  return {
    renderer: {} as THREE.WebGLRenderer,
    camera,
    renderTarget: null,
    goTo,
    preload: () => {},
    isReady: () => false,
    release: () => {},
    has: () => false,
    yieldFrame: () => Promise.resolve(),
  };
}

function walkPath(
  scene: InteriorScene,
  player: PlayerController,
  path: Array<[number, number, number]>,
): THREE.Vector3 {
  const dt = 1 / 60;
  let elapsed = 0;
  const start = new THREE.Vector3(...path[0]);
  player.teleport(start, 0);
  // Settle onto floor
  for (let i = 0; i < 10; i++) {
    player.update(dt, { forward: 0, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    scene.physics.step(dt);
  }

  for (let w = 1; w < path.length; w++) {
    const target = new THREE.Vector3(...path[w]);
    const horizDist = Math.hypot(target.x - player.position.x, target.z - player.position.z);
    const maxSec = (horizDist / PLAYER.walkSpeed) * 2 + 2;
    const maxSteps = Math.ceil(maxSec / dt);
    let reached = false;
    for (let s = 0; s < maxSteps; s++) {
      const dx = target.x - player.position.x;
      const dz = target.z - player.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.6 && Math.abs(player.position.y - target.y) < 0.8) {
        reached = true;
        break;
      }
      // yaw = 0 faces -Z; forward dir is (-sin(yaw), -cos(yaw))
      const wantYaw = Math.atan2(-dx, -dz);
      let dYaw = wantYaw - player.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const mouseDx = -dYaw / PLAYER.mouseSensitivity;
      player.update(dt, { forward: 1, right: 0, run: false, jump: false }, { dx: mouseDx, dy: 0 }, true);
      scene.physics.step(dt);
      elapsed += dt;
      scene.update({ dt, elapsed, player: player.position, camera });
    }
    expect(reached, `failed to reach waypoint ${w} (${target.toArray().join(',')}) from (${player.position.toArray().map((n) => n.toFixed(2)).join(',')})`).toBe(true);
  }
  return player.position.clone();
}

test('the player can walk from the front door to every room', async () => {
  const scene = new InteriorScene();
  await scene.load(makeCtx());
  const player = new PlayerController(camera);
  player.attach(scene.physics, scene.getSpawn('front-door'));
  const layout = createLayout();

  for (const room of ['hall', 'study', 'bedroom', 'terrace'] as RoomId[]) {
    const end = walkPath(scene, player, layout.paths[room]);
    const center = new THREE.Vector3(...layout.rooms[room].center);
    expect(end.distanceTo(center), `room ${room}`).toBeLessThan(1.0);
    expect(Math.abs(end.y - layout.rooms[room].floorY), `room ${room} y`).toBeLessThan(0.1);
  }

  player.detach();
  scene.dispose();
});

test('the terrace railing holds a jumping player', async () => {
  const scene = new InteriorScene();
  await scene.load(makeCtx());
  const layout = createLayout();
  const terrace = layout.rooms.terrace;
  const player = new PlayerController(camera);
  player.attach(scene.physics, {
    position: new THREE.Vector3(terrace.center[0], terrace.floorY, terrace.center[2] + INTERIOR.terrace.depth / 2 - 0.6),
    yaw: Math.PI, // facing +Z (outward toward south railing)
  });

  const dt = 1 / 60;
  for (let i = 0; i < 300; i++) {
    player.update(dt, { forward: 1, right: 0, run: true, jump: true }, { dx: 0, dy: 0 }, true);
    scene.physics.step(dt);
    expect(player.position.y).toBeGreaterThanOrEqual(terrace.floorY - 0.15);
    expect(player.position.z).toBeLessThanOrEqual(terrace.center[2] + INTERIOR.terrace.depth / 2 + 0.1);
  }

  player.detach();
  scene.dispose();
});

test('the spawn is on the floor and not inside a collider', async () => {
  const scene = new InteriorScene();
  await scene.load(makeCtx());
  const spawn = scene.getSpawn('front-door');
  const player = new PlayerController(camera);
  player.attach(scene.physics, spawn);

  const dt = 1 / 60;
  for (let i = 0; i < 120; i++) {
    player.update(dt, { forward: 0, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    scene.physics.step(dt);
  }
  expect(Math.abs(player.position.y)).toBeLessThan(0.05);
  expect(Math.hypot(player.position.x - spawn.position.x, player.position.z - spawn.position.z)).toBeLessThan(0.05);

  player.detach();
  scene.dispose();
});

test('the inside front door starts exactly one transition', async () => {
  const goToCalls: Array<[string, string | undefined]> = [];
  const scene = new InteriorScene();
  await scene.load(makeCtx((id, spawnId) => goToCalls.push([id, spawnId])));
  const door = scene.interactables.find((it) => it.prompt() === '出门');
  expect(door).toBeDefined();

  door!.interact();
  door!.interact();
  door!.interact();
  expect(door!.prompt()).toBeNull();

  const dt = 1 / 60;
  const steps = Math.ceil((INTERIOR.doorSwingTime + 0.2) / dt);
  const pos = new THREE.Vector3();
  for (let i = 0; i < steps; i++) {
    scene.update({ dt, elapsed: i * dt, player: pos, camera });
  }
  expect(goToCalls).toEqual([['grassland', 'castle-exit']]);
  scene.dispose();
});

test('stays within the draw-call and triangle budget', async () => {
  const scene = new InteriorScene();
  await scene.load(makeCtx());
  let drawCalls = 0;
  let triangles = 0;
  scene.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    drawCalls++;
    const idx = m.geometry.index;
    const count = idx ? idx.count : (m.geometry.getAttribute('position')?.count ?? 0);
    triangles += count / 3;
  });
  expect(drawCalls).toBeLessThanOrEqual(INTERIOR.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(INTERIOR.maxTriangles);
  scene.dispose();
});

test('dispose frees geometries, materials and the physics world', async () => {
  const scene = new InteriorScene();
  await scene.load(makeCtx());
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  let dirLight: THREE.DirectionalLight | undefined;
  scene.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      geos.add(m.geometry);
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    }
    if ((o as THREE.DirectionalLight).isDirectionalLight) dirLight = o as THREE.DirectionalLight;
  });
  const phys = scene.physics;
  const geoDisposed = new Set<unknown>();
  const matDisposed = new Set<unknown>();
  for (const g of geos) g.addEventListener('dispose', () => geoDisposed.add(g));
  for (const m of mats) m.addEventListener('dispose', () => matDisposed.add(m));
  const lightSpy = dirLight ? vi.spyOn(dirLight, 'dispose') : undefined;

  scene.dispose();
  expect(geos.size).toBeGreaterThan(5);
  expect(geoDisposed.size).toBe(geos.size);
  expect(matDisposed.size).toBe(mats.size);
  if (lightSpy) expect(lightSpy).toHaveBeenCalled();
  expect(phys.disposed).toBe(true);
});

test('the magic-door spawn faces into the hall and stands on the floor', async () => {
  const scene = new InteriorScene();
  await scene.load(makeCtx());
  const spawn = scene.getSpawn('magic-door');
  expect(spawn.yaw).toBeCloseTo(Math.PI / 2, 6);

  const player = new PlayerController(camera);
  player.attach(scene.physics, spawn);
  const dt = 1 / 60;
  for (let i = 0; i < 120; i++) {
    player.update(dt, { forward: 0, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    scene.physics.step(dt);
  }
  expect(Math.abs(player.position.y)).toBeLessThan(0.05);
  expect(Math.hypot(player.position.x - spawn.position.x, player.position.z - spawn.position.z)).toBeLessThan(0.05);

  player.detach();
  scene.dispose();
});

test('load yields between stages', async () => {
  let yields = 0;
  const ctx = makeCtx();
  ctx.yieldFrame = async () => { yields++; };
  const scene = new InteriorScene();
  await scene.load(ctx);
  expect(yields).toBeGreaterThanOrEqual(6);
  scene.dispose();
});
