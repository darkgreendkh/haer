import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { INTERIOR, PLAYER, RAINGARDEN } from '../../../src/config';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import { PlayerController } from '../../../src/player/PlayerController';
import { SKY_GLSL } from '../../../src/scenes/grassland/sky';
import { RaingardenScene } from '../../../src/scenes/raingarden/RaingardenScene';
import { createRaingardenLayout } from '../../../src/scenes/raingarden/layout';
import { walkPath } from '../../helpers/walkPath';
import { expectDisposesEverything, expectReachable, holdForward, makeCtx, sceneBudget, stageDurations } from '../../helpers/worldChecks';

beforeAll(async () => {
  await initPhysics();
});

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);
const layout = createRaingardenLayout(RAINGARDEN.seed);
const DT = 1 / 60;

function findMesh(scene: THREE.Object3D, name: string): THREE.Mesh {
  const m = scene.getObjectByName(name) as THREE.Mesh | undefined;
  if (!m || !m.isMesh) throw new Error(`no mesh named ${name}`);
  return m;
}

/** Steps player, physics and scene at 60 Hz for `seconds`, with the given input; returns the new elapsed time. */
function drive(scene: RaingardenScene, player: PlayerController, elapsed: number, seconds: number,
  input: { forward: number; mouseDx: number }): number {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    player.update(DT, { forward: input.forward, right: 0, run: false, jump: false }, { dx: input.mouseDx, dy: 0 }, true);
    scene.physics.step(DT);
    elapsed += DT;
    scene.update({ dt: DT, elapsed, player: player.position, camera });
  }
  return elapsed;
}

test('the player can walk from the shed to the pond, the arbour, the birdhouse and into the greenhouse', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  const player = new PlayerController(camera);
  player.attach(scene.physics, scene.getSpawn('magic-door'));

  for (const place of ['pond', 'arbour', 'birdhouse'] as const) {
    const path = layout.paths[place];
    const end = walkPath(scene, player, camera, path);
    const goal = new THREE.Vector3(...path[path.length - 1]);
    expect(Math.hypot(end.x - goal.x, end.z - goal.z), place).toBeLessThan(1.0);
    expect(Math.abs(end.y - goal.y), `${place} y`).toBeLessThan(0.25);
  }

  // The greenhouse: walk up to the door, push it open, let it swing, then walk in.
  const path = layout.paths.greenhouse;
  walkPath(scene, player, camera, path.slice(0, -1));
  const door = scene.interactables.find((it) => it.prompt() === '推开温室门');
  expect(door).toBeDefined();
  door!.interact();
  let elapsed = 0;
  elapsed = drive(scene, player, elapsed, INTERIOR.doorSwingTime + 0.1, { forward: 0, mouseDx: 0 });
  const end = walkPath(scene, player, camera, path.slice(-2));
  const goal = new THREE.Vector3(...path[path.length - 1]);
  expect(Math.hypot(end.x - goal.x, end.z - goal.z)).toBeLessThan(1.0);
  expect(layout.isSheltered({ x: end.x, y: end.y + 1, z: end.z })).toBe(true);

  player.detach();
  scene.dispose();
});

test('the garden walls hold a running, jumping player', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  const player = new PlayerController(camera);
  player.attach(scene.physics, scene.getSpawn('magic-door'));
  const inner = layout.walls.inner;

  // yaw = 0 faces -Z (south); yaw grows to the left.
  const starts: Array<[string, number, number, number]> = [
    ['north', 22, 40, Math.PI],
    ['south', 22, -40, 0],
    ['east', 40, 18, -Math.PI / 2],
    ['west', -40, -18, Math.PI / 2],
    ['north-west corner', -40, 40, (3 * Math.PI) / 4],
  ];
  for (const [name, x, z, yaw] of starts) {
    player.teleport(new THREE.Vector3(x, layout.heightAt(x, z), z), yaw);
    holdForward(scene, player, 5, (feet) => {
      expect(Math.abs(feet.x), `${name}: x ${feet.x.toFixed(2)}`).toBeLessThan(inner);
      expect(Math.abs(feet.z), `${name}: z ${feet.z.toFixed(2)}`).toBeLessThan(inner);
      expect(feet.y, `${name}: feet climbed to ${feet.y.toFixed(2)}`).toBeLessThanOrEqual(layout.heightAt(feet.x, feet.z) + 1.5);
    });
  }

  player.detach();
  scene.dispose();
});

test('walking through a puddle splashes at the feet, standing still does not', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  const player = new PlayerController(camera);
  player.attach(scene.physics, scene.getSpawn('magic-door'));
  const water = findMesh(scene.scene, 'raingarden-water');
  const u = (water.material as THREE.ShaderMaterial).uniforms;
  const rings = u.uRipples.value as THREE.Vector4[];
  const inWindow = (t0: number, t1: number) => rings.filter((r) => r.w > 0 || r.z > 0).filter((r) => r.z >= t0 - 1e-6 && r.z <= t1 + 1e-6);

  const puddle = [...layout.puddles].sort((a, b) => b.radius - a.radius)[0];
  expect(puddle.radius).toBeGreaterThan(0.8);
  const [px, pz] = puddle.center;
  // Walk a tight circle inside the puddle: radius walkSpeed / turn rate = 0.4 m.
  const circle = 0.4;
  const turnRate = PLAYER.walkSpeed / circle;
  player.teleport(new THREE.Vector3(px + circle, layout.heightAt(px, pz), pz), 0);
  let elapsed = drive(scene, player, 10, 0.5, { forward: 0, mouseDx: 0 });
  const t0 = elapsed;
  elapsed = drive(scene, player, elapsed, 2, { forward: 1, mouseDx: -(turnRate * DT) / PLAYER.mouseSensitivity });
  const walked = inWindow(t0, elapsed);
  const expected = 2 / RAINGARDEN.splashInterval;
  expect(walked.length).toBeGreaterThanOrEqual(Math.floor(expected) - 1);
  expect(walked.length).toBeLessThanOrEqual(Math.ceil(expected) + 1);
  for (const r of walked) expect(Math.hypot(r.x - px, r.y - pz), 'ring inside the puddle').toBeLessThan(puddle.radius);

  const t1 = elapsed;
  elapsed = drive(scene, player, elapsed, 2, { forward: 0, mouseDx: 0 });
  expect(inWindow(t1 + DT / 2, elapsed)).toEqual([]);

  // Walking on dry gravel does not splash either.
  const [sx, , sz] = scene.getSpawn('magic-door').position.toArray();
  player.teleport(new THREE.Vector3(sx, layout.heightAt(sx, sz), sz), Math.PI);
  const t2 = elapsed;
  elapsed = drive(scene, player, elapsed, 0.5, { forward: 1, mouseDx: 0 });
  expect(inWindow(t2 + DT / 2, elapsed)).toEqual([]);

  player.detach();
  scene.dispose();
});

test('the greenhouse door and the return door can be aimed at from the path', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  expect(scene.interactables.map((it) => it.prompt())).toEqual(expect.arrayContaining(['推开温室门']));
  const [, , gz] = layout.greenhouse.door.position;
  const [, , rz] = layout.returnDoor.position;
  expectReachable(scene, [
    { x0: -1.5, x1: 1.5, z0: gz - 2.5, z1: gz - 0.8, step: 0.35 },
    { x0: -1.5, x1: 1.5, z0: rz + 0.8, z1: rz + 2.5, step: 0.35 },
  ], layout.heightAt, (it) => ['推开温室门', '城堡那边正在准备…'].includes(it.prompt() ?? ''));
  scene.dispose();
});

test('the spawn is on the ground and not inside a collider', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  const spawn = scene.getSpawn('magic-door');
  expect(spawn.yaw).toBe(Math.PI);
  const player = new PlayerController(camera);
  player.attach(scene.physics, spawn);
  for (let i = 0; i < 120; i++) {
    player.update(DT, { forward: 0, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    scene.physics.step(DT);
  }
  expect(Math.abs(player.position.y - spawn.position.y)).toBeLessThan(0.05);
  expect(Math.hypot(player.position.x - spawn.position.x, player.position.z - spawn.position.z)).toBeLessThan(0.05);
  const ground = scene.physics.castRayDown(spawn.position.x, spawn.position.z, spawn.position.y + 1.5);
  expect(ground).not.toBeNull();
  player.detach();
  scene.dispose();
});

test('stays within the draw-call and triangle budget with one shadow-casting light', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  const { drawCalls, triangles, shadowLights } = sceneBudget(scene.scene);
  expect(shadowLights).toBe(1);
  expect(drawCalls).toBeLessThanOrEqual(RAINGARDEN.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(RAINGARDEN.maxTriangles);
  // The overcast light: key, hemisphere, sky and fog as specified.
  let key: THREE.DirectionalLight | undefined;
  let hemi: THREE.HemisphereLight | undefined;
  scene.scene.traverse((o) => {
    if ((o as THREE.DirectionalLight).isDirectionalLight) key = o as THREE.DirectionalLight;
    if ((o as THREE.HemisphereLight).isHemisphereLight) hemi = o as THREE.HemisphereLight;
  });
  expect(key!.color.getHex()).toBe(0xdfe6ee);
  expect(key!.intensity).toBe(1.6);
  expect(hemi!.color.getHex()).toBe(0xb9c6d2);
  expect(hemi!.groundColor.getHex()).toBe(0x55654a);
  expect(hemi!.intensity).toBe(1.0);
  const fog = scene.scene.fog as THREE.Fog;
  expect(fog.near).toBe(30);
  expect(fog.far).toBe(160);
  const sky = findMesh(scene.scene, 'sky');
  const su = (sky.material as THREE.ShaderMaterial).uniforms;
  expect((su.uHorizon.value as THREE.Color).getHex()).toBe(0xb7c0c6);
  expect((su.uZenith.value as THREE.Color).getHex()).toBe(0x8d99a6);
  expect((su.uSunGlow.value as THREE.Color).getHex()).toBe(0x000000);
  expect(su.uStars.value).toBe(0);
  expect(su.uWash.value).toBe(1.4);
  // Rain, sky, water and the tree silhouette are never culled.
  for (const name of ['raingarden-rain', 'sky', 'raingarden-water', 'raingarden-treeline']) {
    expect(findMesh(scene.scene, name).frustumCulled, name).toBe(false);
  }
  scene.dispose();
});

test('the water mirrors the shared sky and its rings without redeclaring the sky names', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  const mat = findMesh(scene.scene, 'raingarden-water').material as THREE.ShaderMaterial;
  const skyMat = findMesh(scene.scene, 'sky').material as THREE.ShaderMaterial;
  expect(mat.fragmentShader).toContain(SKY_GLSL);
  expect(mat.fragmentShader).toContain('rippleSlope(');
  expect(mat.fragmentShader).toContain('#include <tonemapping_fragment>');
  for (const decl of ['uniform float uTime;', 'float hash3(', 'float valueNoise(', 'float fbm(', 'float skyFade(']) {
    expect(mat.fragmentShader.split(decl).length - 1, decl).toBe(1);
  }
  for (const name of ['uTime', 'uHorizon', 'uZenith']) {
    expect(mat.uniforms[name], name).toBe(skyMat.uniforms[name]);
  }
  expect((mat.uniforms.uRipples.value as unknown[]).length).toBe(RAINGARDEN.ripples);
  scene.dispose();
});

test('load yields between stages and no stage runs longer than 30 ms in tests', async () => {
  const best = await stageDurations(() => new RaingardenScene());
  expect(best.length - 1).toBeGreaterThanOrEqual(9);
  expect(Math.max(...best)).toBeLessThan(30);
});

test('dispose frees geometries, materials and the physics world', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  expectDisposesEverything(scene);
});

test('entering asks for the interior to be preloaded', async () => {
  const preloaded: string[] = [];
  const scene = new RaingardenScene();
  await scene.load(makeCtx({ preload: (id) => preloaded.push(id) }));
  const pos = scene.getSpawn('magic-door').position.clone();
  scene.update({ dt: DT, elapsed: DT, player: pos, camera });
  scene.update({ dt: DT, elapsed: 2 * DT, player: pos, camera });
  expect(preloaded).toEqual(['interior']);
  scene.dispose();
});

test('feet seen through the open magic door (a remote update) neither splash nor block the greenhouse door', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  const water = findMesh(scene.scene, 'raingarden-water');
  const rings = (water.material as THREE.ShaderMaterial).uniforms.uRipples.value as THREE.Vector4[];
  const live = () => rings.filter((r) => r.w > 0 || r.z > 0).length;
  const puddle = [...layout.puddles].sort((a, b) => b.radius - a.radius)[0];
  const [px, pz] = puddle.center;
  const feet = new THREE.Vector3();
  const walk = (remote: boolean, elapsed: number): number => {
    for (let i = 0; i < 120; i++) {
      const a = i * 0.25;
      feet.set(px + 0.4 * Math.cos(a), layout.heightAt(px, pz), pz + 0.4 * Math.sin(a));
      elapsed += DT;
      scene.update({ dt: DT, elapsed, player: feet, camera, ...(remote ? { remote: true } : {}) });
    }
    return elapsed;
  };
  let elapsed = walk(true, 10);
  expect(live()).toBe(0);
  elapsed = walk(false, elapsed);
  expect(live()).toBeGreaterThan(0);

  // Open the greenhouse door with the real player away, then a remote player stands in its doorway.
  const door = scene.interactables.find((it) => it.prompt() === '推开温室门')!;
  const [gx, gy, gz] = layout.greenhouse.door.position;
  feet.set(gx, gy, gz - 3);
  scene.update({ dt: DT, elapsed, player: feet, camera });
  door.interact();
  for (let i = 0; i < 120; i++) {
    elapsed += DT;
    scene.update({ dt: DT, elapsed, player: feet, camera });
  }
  expect(door.prompt()).toBe('关上温室门');
  feet.set(gx, gy, gz);
  scene.update({ dt: DT, elapsed: elapsed + DT, player: feet, camera, remote: true });
  expect(door.prompt()).toBe('关上温室门');
  scene.update({ dt: DT, elapsed: elapsed + 2 * DT, player: feet, camera });
  expect(door.prompt()).toBeNull();
  scene.dispose();
});
