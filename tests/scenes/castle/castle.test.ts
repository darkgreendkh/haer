import * as THREE from 'three';
import { afterEach, beforeAll, expect, test } from 'vitest';
import { CASTLE, INTERIOR, PLAYER } from '../../../src/config';
import { InteractionSystem } from '../../../src/interact/InteractionSystem';
import { PhysicsWorld, initPhysics } from '../../../src/physics/PhysicsWorld';
import { PlayerController } from '../../../src/player/PlayerController';
import type { MoveInput } from '../../../src/player/movement';
import { Castle } from '../../../src/scenes/grassland/castle/Castle';
import { createBlueprint } from '../../../src/scenes/grassland/castle/blueprint';
import { FOOT_COLLIDER } from '../../../src/scenes/grassland/castle/model';
import { castleRoute } from '../../../src/scenes/grassland/castle/route';
import { type HeightFn, sampleHeightGrid } from '../../../src/scenes/grassland/terrain';

const DT = 1 / 60;
const FORWARD: MoveInput = { forward: 1, right: 0, run: false, jump: false };
const BACKWARD: MoveInput = { ...FORWARD, forward: -1 };
const IDLE: MoveInput = { ...FORWARD, forward: 0 };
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
  onFrame?: (p: THREE.Vector3) => void, input = FORWARD, existing?: PlayerController): PlayerController {
  const player = existing ?? new PlayerController(new THREE.PerspectiveCamera());
  if (!existing) player.attach(phys(c), start);
  for (let n = 0; n < Math.round(seconds * 60); n++) {
    clock += DT;
    player.update(DT, input, NO_LOOK, true);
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
    expect(d).toBeGreaterThan(FOOT_COLLIDER.radius + PLAYER.capsuleRadius - 0.1);
  });
  expect(minDist).toBeLessThan(3); // the walk really reached the leg
  expect(c.mode).toBe('docked');
  c.dispose();
});

/** World point at hull-local (0, z) for a castle standing at route s = 0 (yaw only). */
function hullLocalAtStart(z: number): THREE.Vector3 {
  const p = castleRoute.pointAt(0), yaw = castleRoute.yawAt(0);
  return p.add(new THREE.Vector3(z * Math.sin(yaw), 0, z * Math.cos(yaw)));
}

test('a player waiting on the stair footprint while the castle docks is not trapped', () => {
  const porch = createBlueprint(CASTLE.seed).parts.find((p) => p.kind === 'porch')!;
  const porchFrontZ = porch.position[2] - porch.size[2] / 2;
  // On the centre of tread 3's footprint, on the ground, where the stairs will come down.
  const spot = hullLocalAtStart(porchFrontZ - 2.5 * CASTLE.stairDepth);
  const c = makeCastle({ routeS: 0, docked: false });
  const yaw = castleRoute.yawAt(0); // facing the castle's forward: away from the porch
  const player = walkPlayer(c, { position: spot, yaw }, 8, undefined, IDLE);
  expect(c.mode).toBe('docked');
  expect(phys(c).castRayDown(spot.x, spot.z, 50)!).toBeLessThan(0.05); // no stair colliders around the player yet

  const before = player.position.clone();
  walkPlayer(c, { position: spot, yaw }, 2.0, undefined, FORWARD, player);
  expect(player.position.distanceTo(before)).toBeGreaterThan(4); // walked out freely
  tick(c, 0.1, player.position);
  const tread3 = phys(c).castRayDown(spot.x, spot.z, 50)!;
  expect(tread3).toBeGreaterThan(0.3); // clear now: the treads exist

  walkPlayer(c, { position: spot, yaw }, 6, undefined, BACKWARD, player); // back up the stairs
  expect(c.mode).toBe('docked');
  expect(Math.abs(player.position.y - c.position.y)).toBeLessThan(0.15);
  c.dispose();
});

test('a player waiting on the landing in front of the porch does not stop the castle docking', () => {
  const porch = createBlueprint(CASTLE.seed).parts.find((p) => p.kind === 'porch')!;
  const porchFrontZ = porch.position[2] - porch.size[2] / 2;
  for (const treads of [1.5, 2.5]) { // tread 2 and tread 3 centres: where a player naturally waits
    const c = makeCastle({ routeS: 0, docked: false });
    tick(c, 8, hullLocalAtStart(porchFrontZ - treads * CASTLE.stairDepth));
    expect(c.mode, `${treads}`).toBe('docked');
    expect(c.position.y).toBeLessThan(CASTLE.hullBottomDocked + 0.1);
    c.dispose();
  }
});

test('kneeling holds while the player stands under the hull', () => {
  const c = makeCastle({ routeS: 0, docked: false });
  const under = new THREE.Vector3(c.position.x, 0, c.position.z);
  tick(c, 6, under);
  expect(c.mode).toBe('kneeling');
  expect(c.position.y).toBeGreaterThan(CASTLE.hullBottomWalk - 0.1);
  tick(c, 8, nearPlayer); // stepped out from under it
  expect(c.mode).toBe('docked');
  expect(c.position.y).toBeLessThan(CASTLE.hullBottomDocked + 0.1);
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

test('dock, dispose, rebuild gives the same porch spawn and stair flight', () => {
  const state = { routeS: 18, docked: false };
  const c1 = makeCastle(state, slopedGround);
  tick(c1, 60, nearPlayer);
  expect(c1.mode).toBe('docked');
  const spawn1 = c1.porchSpawn();
  const flight1 = c1.stairFlight;
  expect(spawn1).not.toBeNull();
  expect(flight1).not.toBeNull();
  c1.dispose();

  const c2 = makeCastle(state, slopedGround);
  expect(c2.mode).toBe('docked');
  const spawn2 = c2.porchSpawn();
  const flight2 = c2.stairFlight;
  expect(spawn2).not.toBeNull();
  expect(flight2).not.toBeNull();
  expect(spawn2!.position.distanceTo(spawn1!.position)).toBeLessThan(1e-6);
  expect(spawn2!.yaw).toBeCloseTo(spawn1!.yaw, 6);
  expect(flight2!.steps).toBe(flight1!.steps);
  expect(flight2!.rise).toBeCloseTo(flight1!.rise, 6);
  c2.dispose();
});

test('returning from the interior puts the player on the porch facing out', () => {
  const state = { routeS: 18, docked: false };
  const c1 = makeCastle(state, slopedGround);
  tick(c1, 60, nearPlayer);
  expect(c1.mode).toBe('docked');
  c1.dispose();

  const c2 = makeCastle(state, slopedGround);
  const spawn = c2.porchSpawn()!;
  expect(spawn).not.toBeNull();
  const flight = c2.stairFlight!;
  const initialYaw = spawn.yaw;

  // Stand on the porch for 3 seconds: feet stay near porch level and never fall off.
  const player = walkPlayer(c2, spawn, 3, (p) => {
    expect(Math.abs(p.y - c2.position.y)).toBeLessThan(0.15);
  }, IDLE);
  expect(Math.abs(player.position.y - c2.position.y)).toBeLessThan(0.1);
  expect(player.yaw).toBeCloseTo(initialYaw, 5);

  // Walk straight forward (outward) for 8 seconds: descends stairs smoothly onto sloped ground.
  const startDist = Math.hypot(player.position.x - c2.position.x, player.position.z - c2.position.z);
  walkPlayer(c2, spawn, 8, undefined, FORWARD, player);
  const endDist = Math.hypot(player.position.x - c2.position.x, player.position.z - c2.position.z);
  expect(endDist).toBeGreaterThan(startDist + 5);
  expect(player.yaw).toBeCloseTo(initialYaw, 5);
  const groundY = slopedGround(player.position.x, player.position.z);
  expect(Math.abs(player.position.y - groundY)).toBeLessThan(flight.rise);
  c2.dispose();
});

test('the front door is offered only while docked', () => {
  const state = { routeS: 0, docked: false };
  const c = makeCastle(state);
  expect(c.mode).toBe('walking');
  expect(c.door.prompt()).toBeNull();
  tick(c, 60, nearPlayer);
  expect(c.mode).toBe('docked');
  expect(c.door.prompt()).toBe('进入城堡');
  c.dispose();
});

test('the front door starts exactly one transition', () => {
  const c = makeCastle({ routeS: 0, docked: true });
  let enterCount = 0;
  c.onEnter = () => { enterCount++; };

  c.door.interact();
  c.door.interact();
  c.door.interact();
  expect(c.door.prompt()).toBeNull();

  tick(c, INTERIOR.doorSwingTime + 0.2, c.porchSpawn()!.position);
  expect(enterCount).toBe(1);
  c.dispose();
});

test('standing in open air beside the porch does not freeze kneeling', () => {
  const c = makeCastle({ routeS: 0, docked: false });
  // Hull-local (4.5, 0, -11.0): beside the narrower porch, under open sky (not under the hull barrel or porch)
  const p = castleRoute.pointAt(0);
  const yaw = castleRoute.yawAt(0);
  const besidePorch = new THREE.Vector3(4.5, 0, -11.0).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(p);
  tick(c, 10, besidePorch);
  expect(c.mode).toBe('docked');
  c.dispose();
});

test('the front door is reachable from the entire porch including the top of the stairs', () => {
  const c = makeCastle({ routeS: 0, docked: true });
  tick(c, 0.1, c.porchSpawn()!.position);
  c.object.updateMatrixWorld(true);
  const root = c.object.children[0];
  const cam = new THREE.PerspectiveCamera(70, 1.5, 0.1, 1000);
  const sys = new InteractionSystem({ setPrompt: () => {} });

  // Top of the stairs (porch front edge z = -12.2) looking straight at the door
  const topStairsFeet = new THREE.Vector3(0, 0, -12.2).applyMatrix4(root.matrixWorld);
  cam.position.set(topStairsFeet.x, topStairsFeet.y + PLAYER.eyeHeight, topStairsFeet.z);
  cam.lookAt(c.doorPosition);
  cam.updateMatrixWorld(true);

  const picked = sys.update(cam, phys(c), [c.door], false, true);
  expect(picked).toBe(c.door);
  c.dispose();
});
