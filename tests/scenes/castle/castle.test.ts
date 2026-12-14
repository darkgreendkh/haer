import * as THREE from 'three';
import { afterEach, beforeAll, expect, test } from 'vitest';
import { CASTLE, PLAYER } from '../../../src/config';
import { PhysicsWorld, initPhysics } from '../../../src/physics/PhysicsWorld';
import { PlayerController } from '../../../src/player/PlayerController';
import type { MoveInput } from '../../../src/player/movement';
import { Castle } from '../../../src/scenes/grassland/castle/Castle';
import { castleRoute } from '../../../src/scenes/grassland/castle/route';
import { type HeightFn, sampleHeightGrid } from '../../../src/scenes/grassland/terrain';

const DT = 1 / 60;
const FORWARD: MoveInput = { forward: 1, right: 0, run: false, jump: false };
const NO_LOOK = { dx: 0, dy: 0 };

beforeAll(async () => {
  await initPhysics();
});

const flatGround: HeightFn = () => 0;
/** Gentle rolling ground (slopes under 8 %), matched by a physics heightfield. */
const slopedGround: HeightFn = (x, z) => 1.6 * Math.sin(x / 23 + 0.4) + 1.1 * Math.sin(z / 31 + 1.3);

const far = new THREE.Vector3(500, 0, 500);
/** 20 m to the side of the route start: inside stopRadius from the first frame. */
const nearPlayer = (() => {
  const p = castleRoute.pointAt(0);
  const yaw = castleRoute.yawAt(0);
  return p.add(new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(20));
})();

let worlds: PhysicsWorld[] = [];
afterEach(() => {
  for (const w of worlds) w.dispose();
  worlds = [];
  physicsOf.clear();
});

function makeWorld(ground: HeightFn): PhysicsWorld {
  const physics = new PhysicsWorld();
  worlds.push(physics);
  if (ground === flatGround) {
    physics.addBox({ x: 0, y: -1, z: 0 }, { x: 400, y: 1, z: 400 });
  } else {
    const size = 480, samples = 481;
    physics.addHeightfield(sampleHeightGrid(ground, size, samples), samples, size);
  }
  return physics;
}

function makeCastle(state = { routeS: 0, docked: false }, ground: HeightFn = flatGround) {
  const physics = makeWorld(ground);
  const castle = new Castle(physics, ground, state);
  physicsOf.set(castle, physics);
  return castle;
}

const physicsOf = new Map<Castle, PhysicsWorld>();
const phys = (c: Castle): PhysicsWorld => physicsOf.get(c)!;

let clock = 0;
function tick(c: Castle, seconds: number, player: THREE.Vector3, onFrame?: () => void) {
  for (let n = 0; n < Math.round(seconds * 60); n++) {
    clock += DT;
    c.update(DT, clock, player);
    phys(c).step(DT);
    onFrame?.();
  }
}

/** Player starts at the castle's exit spawn and walks toward the castle; castle and player step together. */
function walkPlayer(c: Castle, start: { position: THREE.Vector3; yaw: number }, seconds: number,
  onFrame?: (p: THREE.Vector3) => void): PlayerController {
  const player = new PlayerController(new THREE.PerspectiveCamera());
  player.attach(phys(c), start);
  for (let n = 0; n < Math.round(seconds * 60); n++) {
    clock += DT;
    player.update(DT, FORWARD, NO_LOOK, true);
    c.update(DT, clock, player.position);
    phys(c).step(DT);
    onFrame?.(player.position);
  }
  return player;
}

test('walks along the route when nobody is near', () => {
  const c = makeCastle(); const p0 = c.position.clone();
  tick(c, 10, far);
  expect(c.mode).toBe('walking'); expect(c.position.distanceTo(p0)).toBeGreaterThan(8);
  c.dispose();
});

test('stops before reaching a player standing on the route', () => {
  const state = { routeS: 0, docked: false }; const c = makeCastle(state);
  const player = castleRoute.pointAt(40);
  tick(c, 60, player);
  expect(c.mode).toBe('docked');
  expect(state.docked).toBe(true);
  expect(Math.hypot(c.position.x - player.x, c.position.z - player.z)).toBeGreaterThan(CASTLE.stopRadius - 3);
  c.dispose();
});

test('stairs reach the ground with climbable risers', () => {
  const c = makeCastle({ routeS: 0, docked: false }, slopedGround); tick(c, 60, nearPlayer);
  expect(c.mode).toBe('docked');
  const spawn = c.exitSpawn()!;
  expect(spawn).not.toBeNull();
  expect(Math.abs(spawn.position.y - slopedGround(spawn.position.x, spawn.position.z))).toBeLessThan(1e-6);

  // Flight geometry: every riser climbable, bottom tread within one rise of the ground below it.
  const f = c.stairFlight!;
  expect(f).not.toBeNull();
  expect(f.rise).toBeLessThanOrEqual(PLAYER.stepHeight);
  expect(f.rise).toBeLessThanOrEqual(CASTLE.stairRiseMax + 1e-9);
  const bottom = f.bottomTread;
  const gap = bottom.y - slopedGround(bottom.x, bottom.z);
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThanOrEqual(f.rise + 0.06); // + breathing amplitude

  const porchY = c.position.y; // porch floor is level with the hull bottom
  const door = c.doorPosition;
  const player = walkPlayer(c, spawn, 6);
  expect(c.mode).toBe('docked');
  expect(Math.abs(player.position.y - c.position.y)).toBeLessThan(0.15);
  expect(Math.abs(player.position.y - porchY)).toBeLessThan(0.15);
  expect(Math.hypot(player.position.x - door.x, player.position.z - door.z)).toBeLessThan(3);

  // Standing on the breathing porch for a while does not sink the player through it.
  const ctl = player;
  for (let n = 0; n < 300; n++) {
    clock += DT;
    ctl.update(DT, { forward: 0, right: 0, run: false, jump: false }, NO_LOOK, true);
    c.update(DT, clock, ctl.position);
    phys(c).step(DT);
  }
  expect(Math.abs(ctl.position.y - c.position.y)).toBeLessThan(0.15);
  c.dispose();
});

test('restores a docked castle from state', () => {
  const c = makeCastle({ routeS: 123, docked: true });
  expect(c.mode).toBe('docked'); expect(c.exitSpawn()).not.toBeNull();
  expect(c.stairFlight).not.toBeNull();
  // Stair colliders exist from the constructor: a ray just in front of the porch hits a tread.
  const t = c.stairFlight!.bottomTread;
  const hit = phys(c).castRayDown(t.x, t.z, 50);
  expect(hit).not.toBeNull();
  expect(hit!).toBeGreaterThan(0.05);
  c.dispose();
});

test('resumes walking after the player leaves', () => {
  const state = { routeS: 0, docked: true };
  const c = makeCastle(state); tick(c, 30, far);
  expect(c.mode).toBe('walking');
  expect(state.docked).toBe(false);
  expect(state.routeS).toBeGreaterThan(0);
  c.dispose();
});

test('the player cannot walk through a leg', () => {
  const c = makeCastle({ routeS: 0, docked: true });
  tick(c, 0.5, nearPlayer);
  const foot = c.footPosition(0).clone();
  // Start 8 m outside the left-front foot (hull-local -X), facing it.
  const yaw = castleRoute.yawAt(0);
  const out = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw)); // hull-local -X in world space
  const start = foot.clone().addScaledVector(out, 8).setY(0);
  const startYaw = Math.atan2(out.x, out.z); // forward (-sin, -cos) points back along -out
  let minDist = Infinity;
  walkPlayer(c, { position: start, yaw: startYaw }, 5, (p) => {
    const d = Math.hypot(p.x - foot.x, p.z - foot.z);
    minDist = Math.min(minDist, d);
    expect(d).toBeGreaterThan(PLAYER.capsuleRadius + CASTLE.shinRadiusBottom);
  });
  expect(minDist).toBeLessThan(3); // the walk really reached the leg
  expect(c.mode).toBe('docked');
  c.dispose();
});

test('stays within the draw-call budget and removes its bodies on dispose', () => {
  const c = makeCastle({ routeS: 0, docked: true });
  expect(c.drawCalls()).toBeLessThanOrEqual(CASTLE.maxDrawCalls);
  const bodies = phys(c).world.bodies.len();
  expect(bodies).toBeGreaterThan(1);
  c.dispose();
  expect(phys(c).world.bodies.len()).toBe(0); // the ground is a parentless static collider
});
