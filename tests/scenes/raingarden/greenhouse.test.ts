import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { INTERIOR, PLAYER, PORTAL, RAINGARDEN } from '../../../src/config';
import { PhysicsWorld, initPhysics } from '../../../src/physics/PhysicsWorld';
import { PlayerController } from '../../../src/player/PlayerController';
import { buildGreenhousePlants, createGreenhouse } from '../../../src/scenes/raingarden/greenhouse';
import { createRaingardenLayout } from '../../../src/scenes/raingarden/layout';

beforeAll(async () => {
  await initPhysics();
});

const layout = createRaingardenLayout(RAINGARDEN.seed);
const DT = 1 / 60;

function rig() {
  const physics = new PhysicsWorld();
  const gh = createGreenhouse(layout, physics);
  for (const c of gh.colliders ?? []) {
    physics.addBox(
      { x: c.center[0], y: c.center[1], z: c.center[2] },
      { x: c.size[0] / 2, y: c.size[1] / 2, z: c.size[2] / 2 },
      c.rotY ?? 0,
      c.tiltX ?? 0,
      { guard: c.guard },
    );
  }
  const door = gh.interactables.find((it) => it.prompt() === '推开温室门');
  expect(door).toBeDefined();
  let elapsed = 0;
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      elapsed += DT;
      gh.update(DT, elapsed);
      physics.step(DT);
    }
  };
  const { position: [x, y, z], rotY } = layout.greenhouse.door;
  /** Door-local point d metres along +Z (into the greenhouse) from the threshold centre. */
  const along = (d: number, up = 0) => new THREE.Vector3(x + d * Math.sin(rotY), y + up, z + d * Math.cos(rotY));
  /** Distance to the first collider along a horizontal ray through the doorway from 1.5 m outside, or null. */
  const doorwayRay = (up: number) => {
    const from = along(-1.5, up);
    return physics.castRay(from, { x: Math.sin(rotY), y: 0, z: Math.cos(rotY) }, 3);
  };
  return { physics, gh, door: door!, run, along, doorwayRay };
}

test('the shut greenhouse door blocks the doorway and an open one does not', () => {
  const { physics, gh, door, run, doorwayRay, along } = rig();
  gh.setPlayer(along(-3));
  for (const up of [0.4, 1.0, 1.8]) {
    const hit = doorwayRay(up);
    expect(hit, `shut at ${up} m`).not.toBeNull();
    expect(hit!).toBeGreaterThan(1.2);
    expect(hit!).toBeLessThan(1.6);
  }
  door.interact();
  expect(door.prompt()).toBe('关上温室门');
  run(INTERIOR.doorSwingTime / 2);
  // Swinging: the doorway collider is already gone.
  for (const up of [0.4, 1.0, 1.8]) expect(doorwayRay(up), `swinging at ${up} m`).toBeNull();
  run(INTERIOR.doorSwingTime);
  expect(gh.doorOpenness).toBe(1);
  for (const up of [0.4, 1.0, 1.8]) expect(doorwayRay(up), `open at ${up} m`).toBeNull();
  // Closing: blocked again only once fully shut.
  door.interact();
  run(INTERIOR.doorSwingTime / 2);
  expect(doorwayRay(1.0)).toBeNull();
  run(INTERIOR.doorSwingTime);
  expect(gh.doorOpenness).toBe(0);
  expect(doorwayRay(1.0)).not.toBeNull();
  expect(door.prompt()).toBe('推开温室门');
  gh.dispose();
  physics.dispose();
});

test('the greenhouse door cannot be closed on the player', () => {
  const { physics, gh, door, run, along } = rig();
  gh.setPlayer(along(-3));
  door.interact();
  run(INTERIOR.doorSwingTime + 0.1);
  expect(gh.doorOpenness).toBe(1);

  gh.setPlayer(along(-0.3));
  expect(0.3).toBeLessThan(PORTAL.closeClearance);
  expect(door.prompt()).toBeNull();
  door.interact();
  run(INTERIOR.doorSwingTime + 0.1);
  expect(gh.doorOpenness).toBe(1);

  // Standing in the doorway from inside is just as safe.
  gh.setPlayer(along(0.4));
  expect(door.prompt()).toBeNull();

  gh.setPlayer(along(-1));
  expect(door.prompt()).toBe('关上温室门');
  door.interact();
  run(INTERIOR.doorSwingTime + 0.1);
  expect(gh.doorOpenness).toBe(0);
  gh.dispose();
  physics.dispose();
});

test('walking into the doorway while the greenhouse door closes never traps the player', () => {
  // Press "close" from just outside the clearance and keep walking in: the door must not shut its collider onto them.
  // Starts that reach the doorway just as the swing ends (the reviewer wedged the player from 1.9-2.15 m).
  for (const start of [-0.1, 0, 0.1, 0.15].map((d) => INTERIOR.doorSwingTime * PLAYER.walkSpeed + d)) {
    const { physics, gh, door, along, doorwayRay } = rig();
    const [, fy] = layout.greenhouse.door.position;
    const { rotY } = layout.greenhouse.door;
    physics.addBox({ x: along(0).x, y: fy - 0.25, z: along(0).z }, { x: 20, y: 0.25, z: 20 }, rotY);
    const player = new PlayerController(new THREE.PerspectiveCamera());
    // yaw faces (-sin, -cos): rotY + PI faces into the greenhouse.
    player.attach(physics, { position: along(-start), yaw: rotY + Math.PI });
    const localZ = () => (player.position.x - along(0).x) * Math.sin(rotY) + (player.position.z - along(0).z) * Math.cos(rotY);
    const still = { forward: 0, right: 0, run: false, jump: false };
    const walk = { forward: 1, right: 0, run: false, jump: false };
    let elapsed = 0;
    const frame = (input: typeof still) => {
      elapsed += DT;
      player.update(DT, input, { dx: 0, dy: 0 }, true);
      gh.setPlayer(player.position);
      gh.update(DT, elapsed);
      physics.step(DT);
    };
    gh.setPlayer(player.position);
    door.interact();
    for (let i = 0; i < Math.round((INTERIOR.doorSwingTime + 0.1) / DT); i++) frame(still);
    expect(gh.doorOpenness).toBe(1);
    expect(door.prompt(), `close offered from ${start.toFixed(2)} m`).toBe('关上温室门');
    door.interact();
    for (let i = 0; i < Math.round(2 / DT); i++) {
      frame(walk);
      const shut = doorwayRay(1.0);
      if (shut !== null && shut > 1.2 && shut < 1.6) {
        // The shut box (0.08 m half-depth) is in the doorway: the capsule must be clear of it.
        expect(Math.abs(localZ()), `inside the active shut box from ${start.toFixed(2)} m at t=${(i * DT).toFixed(2)}`)
          .toBeGreaterThanOrEqual(0.08 + PLAYER.capsuleRadius - 0.02);
      }
    }
    expect(localZ(), `walked through from ${start.toFixed(2)} m`).toBeGreaterThan(1.5);
    // The door swung back open for them.
    expect(gh.doorOpenness).toBe(1);
    player.detach();
    gh.dispose();
    physics.dispose();
  }
});

test('the greenhouse is glass on a dark frame, with planting benches inside', () => {
  const physics = new PhysicsWorld();
  const gh = createGreenhouse(layout, physics);
  const glass = gh.group.getObjectByName('raingarden-greenhouse-glass') as THREE.Mesh;
  expect(glass).toBeDefined();
  const mat = glass.material as THREE.Material;
  expect(mat.transparent).toBe(true);
  expect(mat.opacity).toBeGreaterThanOrEqual(0.2);
  expect(mat.opacity).toBeLessThanOrEqual(0.3);
  expect(mat.depthWrite).toBe(false);
  expect(gh.group.getObjectByName('raingarden-greenhouse-frame')).toBeDefined();
  // Walls and roof have colliders, the roof ones tilted.
  expect((gh.colliders ?? []).some((c) => (c.tiltX ?? 0) !== 0)).toBe(true);
  expect(gh.lights).toEqual([]);

  // Benches and plants stand inside, with colliders, and leave the aisle from the door clear.
  const inside = buildGreenhousePlants(layout);
  expect(inside.group.getObjectByName('raingarden-greenhouse-plants')).toBeDefined();
  expect(inside.colliders.length).toBeGreaterThanOrEqual(5);
  const { interior, door } = layout.greenhouse;
  const [dx] = door.position;
  const walk = layout.paths.greenhouse;
  const endZ = walk[walk.length - 1][2];
  for (const c of inside.colliders) {
    const p = new THREE.Vector3(...c.center);
    expect(interior.containsPoint(p), 'furnishing inside the greenhouse').toBe(true);
    if (c.center[2] - c.size[2] / 2 > endZ + 0.8) continue; // the back bench, beyond the end of the walk
    expect(Math.abs(c.center[0] - dx) - c.size[0] / 2, 'aisle clear').toBeGreaterThan(0.9);
  }
  gh.dispose();
  physics.dispose();
});
