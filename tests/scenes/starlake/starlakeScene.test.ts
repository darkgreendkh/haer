import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { STARLAKE } from '../../../src/config';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import { PlayerController } from '../../../src/player/PlayerController';
import { SKY_GLSL } from '../../../src/scenes/grassland/sky';
import { StarlakeScene } from '../../../src/scenes/starlake/StarlakeScene';
import { createStarlakeLayout, type StarlakeLayout } from '../../../src/scenes/starlake/layout';
import { walkPath } from '../../helpers/walkPath';
import { expectDisposesEverything, holdForward, makeCtx, sceneBudget, stageDurations } from '../../helpers/worldChecks';

beforeAll(async () => {
  await initPhysics();
});

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);
const layout = createStarlakeLayout(STARLAKE.seed);

function findMesh(scene: THREE.Object3D, name: string): THREE.Mesh {
  const m = scene.getObjectByName(name) as THREE.Mesh | undefined;
  if (!m || !m.isMesh) throw new Error(`no mesh named ${name}`);
  return m;
}

function onJetty(l: StarlakeLayout, x: number, z: number): boolean {
  const { from, to, width } = l.jetty;
  return Math.abs(x - from[0]) <= width / 2 + 0.01 && z <= from[1] + 0.01 && z >= to[1] - 0.01;
}

test('the player can walk from the boathouse to the jetty tip, both shores and the meadow', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  const player = new PlayerController(camera);
  player.attach(scene.physics, scene.getSpawn('magic-door'));

  for (const place of ['jetty', 'east-shore', 'west-shore', 'meadow'] as const) {
    const path = layout.paths[place];
    const end = walkPath(scene, player, camera, path);
    const goal = new THREE.Vector3(...path[path.length - 1]);
    expect(Math.hypot(end.x - goal.x, end.z - goal.z), place).toBeLessThan(1.0);
    expect(Math.abs(end.y - goal.y), `${place} y`).toBeLessThan(0.25);
  }

  player.detach();
  scene.dispose();
});

test('the shoreline fence and jetty rails hold a running, jumping player', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  const player = new PlayerController(camera);
  player.attach(scene.physics, scene.getSpawn('magic-door'));

  const shorePoint = (a: number, d: number): THREE.Vector3 => {
    const r = layout.shoreRadiusAt(a) + d;
    const x = r * Math.cos(a);
    const z = r * Math.sin(a);
    return new THREE.Vector3(x, layout.heightAt(x, z), z);
  };
  const [jx] = layout.jetty.from;
  const midZ = layout.jetty.to[1] + 7;
  const starts: Array<[string, THREE.Vector3, number]> = [];
  for (const [name, a] of [['east shore', 0], ['west shore', Math.PI]] as const) {
    const p = shorePoint(a, 3);
    starts.push([name, p, Math.atan2(p.x, p.z)]); // facing the lake centre
  }
  starts.push(['jetty middle, east', new THREE.Vector3(jx, layout.jetty.deckY, midZ), -Math.PI / 2]);
  starts.push(['jetty middle, west', new THREE.Vector3(jx, layout.jetty.deckY, midZ), Math.PI / 2]);
  starts.push(['jetty tip', new THREE.Vector3(jx, layout.jetty.deckY, layout.jetty.to[1] + 1.5), 0]);

  for (const [name, start, yaw] of starts) {
    player.teleport(start, yaw);
    holdForward(scene, player, 5, (feet) => {
      expect(feet.y, `${name}: feet above the water`).toBeGreaterThanOrEqual(layout.waterY + 0.2);
      const onLand = Math.hypot(feet.x, feet.z) >= layout.shoreRadiusAt(Math.atan2(feet.z, feet.x));
      expect(onLand || onJetty(layout, feet.x, feet.z), `${name}: feet left the shore at ${feet.x.toFixed(2)}, ${feet.z.toFixed(2)}`).toBe(true);
    });
  }

  player.detach();
  scene.dispose();
});

test('the spawn is on the ground and not inside a collider', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  const spawn = scene.getSpawn('magic-door');
  expect(spawn.yaw).toBe(0);
  const player = new PlayerController(camera);
  player.attach(scene.physics, spawn);

  const dt = 1 / 60;
  for (let i = 0; i < 120; i++) {
    player.update(dt, { forward: 0, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    scene.physics.step(dt);
  }
  expect(Math.abs(player.position.y - spawn.position.y)).toBeLessThan(0.05);
  expect(Math.hypot(player.position.x - spawn.position.x, player.position.z - spawn.position.z)).toBeLessThan(0.05);

  player.detach();
  scene.dispose();
});

test('stays within the draw-call and triangle budget with one shadow-casting light', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  const { drawCalls, triangles, shadowLights } = sceneBudget(scene.scene);
  let points = 0;
  scene.scene.traverse((o) => {
    if ((o as THREE.Points).isPoints) points++;
  });
  // Fireflies, motes, and the season drift (L6).
  expect(points).toBe(3);
  expect(shadowLights).toBe(1);
  expect(drawCalls + points).toBeLessThanOrEqual(STARLAKE.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(STARLAKE.maxTriangles);
  scene.dispose();
});

test('load yields between stages and no stage runs longer than 30 ms in tests', async () => {
  const best = await stageDurations(() => new StarlakeScene());
  expect(best.length - 1).toBeGreaterThanOrEqual(8);
  expect(Math.max(...best)).toBeLessThan(30);
});

test('dispose frees geometries, materials and the physics world', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  expectDisposesEverything(scene);
});

test('the lake shader reads the same treeline terms as the silhouette', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  const lake = findMesh(scene.scene, 'starlake-lake');
  const u = (lake.material as THREE.ShaderMaterial).uniforms;
  const terms = (u.uTreeTerms.value as THREE.Vector3[]).map((v) => [v.x, v.y, v.z]);
  expect(terms).toEqual(layout.treeline.terms.map((t) => [...t]));
  expect(u.uTreeBase.value).toBe(layout.treeline.base);
  expect(u.uTreeRadius.value).toBe(layout.treeline.radius);
  expect(lake.frustumCulled).toBe(false);

  // The silhouette's top edge follows treelineHeight at the treeline radius.
  const ridge = findMesh(scene.scene, 'starlake-treeline');
  expect(ridge.frustumCulled).toBe(false);
  const pos = ridge.geometry.getAttribute('position');
  let tops = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    expect(Math.hypot(x, z)).toBeCloseTo(layout.treeline.radius, 3);
    if (pos.getY(i) > 5) {
      tops++;
      expect(pos.getY(i)).toBeCloseTo(layout.treelineHeight(Math.atan2(z, x)), 3);
    }
  }
  expect(tops).toBeGreaterThan(100);
  scene.dispose();
});

test('the lake mirrors the shared sky through reflect() and shares its uniforms without redeclaring them', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  const lake = findMesh(scene.scene, 'starlake-lake');
  const sky = findMesh(scene.scene, 'sky');
  const mat = lake.material as THREE.ShaderMaterial;
  expect(mat.fragmentShader).toContain(SKY_GLSL);
  expect(mat.fragmentShader).toContain('skyWash( R ) + skyStars( R )');
  expect(mat.fragmentShader).toMatch(/reflect\( V, N \)/);
  expect(mat.fragmentShader).toContain('rippleSlope(');
  expect(mat.fragmentShader).toContain('#include <tonemapping_fragment>');
  // One declaration of each sky name: the lake's own helpers are named apart.
  for (const decl of ['uniform float uTime;', 'float hash3(', 'float valueNoise(', 'float fbm(', 'float skyFade(', 'vec3 skyWash(', 'vec3 skyGlow(', 'vec3 skyStars(']) {
    expect(mat.fragmentShader.split(decl).length - 1, decl).toBe(1);
  }
  // Same uniform objects: the sky's clock and moon reach the reflection.
  const skyUniforms = (sky.material as THREE.ShaderMaterial).uniforms;
  for (const name of ['uTime', 'uHorizon', 'uZenith', 'uSunDir', 'uStars', 'uDiscRadius']) {
    expect(mat.uniforms[name], name).toBe(skyUniforms[name]);
  }
  scene.dispose();
});

test('the moon\'s reflection is a bright, soft glint added after the Fresnel mix', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  const mat = findMesh(scene.scene, 'starlake-lake').material as THREE.ShaderMaterial;
  const frag = mat.fragmentShader;
  const u = mat.uniforms;
  // The crisp sky disc is not part of the Fresnel-mixed reflection; the glint is added to the mixed colour after it.
  const mixAt = frag.indexOf('vec3 col = mix( uDeep, refl, fresnel );');
  const glintAt = frag.indexOf('col += uSunGlow * uGlintGain * exp( -moonAng * moonAng ) * skyFade( uSunDir )');
  expect(mixAt).toBeGreaterThan(0);
  expect(glintAt).toBeGreaterThan(mixAt);
  const main = frag.slice(frag.indexOf('void main()'));
  expect(main).not.toContain('skyColor(');
  expect(main).not.toContain('skyGlow(');

  // The glint as the shader computes it: gain * moon colour * exp(-(angle / width)^2) * skyFade(moon direction),
  // on top of a non-negative water colour. Its core and the moon disc's own edge (0.03 rad) clear the bloom
  // threshold like the sky's moon; it fades smoothly to nothing (no hard edge).
  const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const sunDir = u.uSunDir.value as THREE.Vector3;
  const fade = THREE.MathUtils.smoothstep(sunDir.y, 0, 0.25);
  const glint = (ang: number) =>
    lum(u.uSunGlow.value as THREE.Color) * (u.uGlintGain.value as number) * Math.exp(-((ang / (u.uGlintWidth.value as number)) ** 2)) * fade;
  expect(glint(0)).toBeGreaterThan(0.85);
  expect(glint(0.03)).toBeGreaterThan(0.85);
  expect(glint(0.15)).toBeLessThan(0.01);
  // Wider than the disc, so ripples and noise blur it rather than cut it.
  expect(u.uGlintWidth.value as number).toBeGreaterThan(u.uDiscRadius.value as number);
  scene.dispose();
});

test('the moon is the key light and the boathouse windows glow above the bloom threshold', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  let key: THREE.DirectionalLight | undefined;
  scene.scene.traverse((o) => {
    if ((o as THREE.DirectionalLight).isDirectionalLight) key = o as THREE.DirectionalLight;
  });
  expect(key!.color.getHex()).toBe(0xc8d4ff);
  expect(key!.intensity).toBe(STARLAKE.moonIntensity);
  const windows = findMesh(scene.scene, 'starlake-boathouse-windows');
  const c = (windows.material as THREE.MeshBasicMaterial).color;
  expect(0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b).toBeGreaterThan(0.85);
  scene.dispose();
});

test('entering asks for the interior to be preloaded', async () => {
  const preloaded: string[] = [];
  const scene = new StarlakeScene();
  await scene.load(makeCtx({ preload: (id) => preloaded.push(id) }));
  const pos = scene.getSpawn('magic-door').position.clone();
  scene.update({ dt: 1 / 60, elapsed: 1 / 60, player: pos, camera });
  scene.update({ dt: 1 / 60, elapsed: 2 / 60, player: pos, camera });
  expect(preloaded).toEqual(['interior']);
  scene.dispose();
});

test('a player seen through the open magic door (a remote update) scatters no fireflies', async () => {
  const positions = async (remote: boolean): Promise<number[]> => {
    const scene = new StarlakeScene();
    await scene.load(makeCtx());
    const flies = scene.scene.getObjectByName('starlake-fireflies') as THREE.Points;
    const [mx, mz] = layout.meadow.center;
    const feet = remote ? new THREE.Vector3(mx, layout.heightAt(mx, mz), mz) : new THREE.Vector3(0, 0, 400);
    const dt = 1 / 60;
    for (let i = 1; i <= 30; i++) {
      scene.update({ dt, elapsed: i * dt, player: feet, camera, ...(remote ? { remote: true } : {}) });
    }
    const out = Array.from(flies.geometry.getAttribute('position').array as Float32Array);
    scene.dispose();
    return out;
  };
  // Remote feet in the middle of the meadow leave the fireflies exactly where they wander with nobody near.
  expect(await positions(true)).toEqual(await positions(false));
});
