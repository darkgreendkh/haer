import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { PLAYER, STARLAKE } from '../../../src/config';
import { InteractionSystem } from '../../../src/interact/InteractionSystem';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import { createSky } from '../../../src/scenes/grassland/sky';
import type { RoomBuild } from '../../../src/scenes/RoomBuild';
import { StarlakeScene } from '../../../src/scenes/starlake/StarlakeScene';
import { LANTERN_GLINTS, createLake } from '../../../src/scenes/starlake/lake';
import { createStarlakeLayout } from '../../../src/scenes/starlake/layout';
import { createStarlakeProps } from '../../../src/scenes/starlake/props';
import { RippleRings } from '../../../src/scenes/world/ripples';
import { expectReachable, lightSnapshot, makeCtx, sceneBudget, type Zone } from '../../helpers/worldChecks';

beforeAll(async () => {
  await initPhysics();
});

const layout = createStarlakeLayout(STARLAKE.seed);
const DT = 1 / 60;

interface Rig {
  props: RoomBuild;
  meteor: THREE.Vector4;
  glints: Array<{ i: number; pos: THREE.Vector3; intensity: number }>;
  spawns: Array<{ x: number; z: number; t: number }>;
  /** Steps the props `seconds` forward at 60 Hz; `each` runs after every frame. */
  run(seconds: number, each?: (t: number) => void): void;
  readonly time: number;
}

function makeRig(): Rig {
  const sky = createSky();
  sky.mesh.geometry.dispose();
  (sky.mesh.material as THREE.Material).dispose();
  const ripples = new RippleRings(STARLAKE.ripples);
  const glints: Rig['glints'] = [];
  const spawns: Rig['spawns'] = [];
  let elapsed = 0;
  const spawn = ripples.spawn.bind(ripples);
  ripples.spawn = (x: number, z: number, strength?: number) => {
    spawns.push({ x, z, t: elapsed });
    spawn(x, z, strength);
  };
  const lake = {
    setGlint(i: number, pos: THREE.Vector3, intensity: number) {
      glints.push({ i, pos: pos.clone(), intensity });
    },
  };
  const props = createStarlakeProps(layout, { sky: sky.uniforms, lake, ripples });
  props.group.updateMatrixWorld(true);
  return {
    props,
    meteor: sky.uniforms.uMeteor.value as THREE.Vector4,
    glints,
    spawns,
    run(seconds, each) {
      const frames = Math.round(seconds / DT);
      for (let f = 0; f < frames; f++) {
        elapsed += DT;
        ripples.update(elapsed);
        props.update(DT, elapsed);
        props.group.updateMatrixWorld(true);
        each?.(elapsed);
      }
    },
    get time() {
      return elapsed;
    },
  };
}

function item(props: RoomBuild, prompt: string) {
  const found = props.interactables.find((it) => it.prompt() === prompt);
  if (!found) throw new Error(`no interactable prompting ${prompt}`);
  return found;
}

function meshesNamed(root: THREE.Object3D, prefix: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.name.startsWith(prefix)) out.push(m);
  });
  return out;
}

function inLake(x: number, z: number): boolean {
  return Math.hypot(x, z) < layout.shoreRadiusAt(Math.atan2(z, x));
}

const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

test('the lake has between 5 and 10 interactables (the return door not counted)', () => {
  const { props } = makeRig();
  expect(props.interactables.length).toBeGreaterThanOrEqual(5);
  expect(props.interactables.length).toBeLessThanOrEqual(10);
  for (const prompt of ['点亮灯笼', '推一下小船', '打个水漂', '看看星星', '碰一下风铃']) {
    expect(props.interactables.some((it) => it.prompt() === prompt), prompt).toBe(true);
  }
  expect(props.interactables.filter((it) => it.prompt() === '点亮灯笼')).toHaveLength(4);
  props.dispose();
});

test('lanterns toggle without adding or hiding lights and light their glint on the lake', () => {
  const { props, glints, run } = makeRig();
  const scene = new THREE.Scene();
  scene.add(props.group);
  for (const l of props.lights) scene.add(l);
  const before = lightSnapshot(scene);

  const lanterns = props.interactables.filter((it) => it.prompt() === '点亮灯笼');
  expect(lanterns).toHaveLength(4);
  const used = new Set<number>();
  for (const lantern of lanterns) {
    const [glass] = meshesNamed(lantern.object, 'starlake-lantern-glass');
    expect(glass).toBeDefined();
    const color = (glass.material as THREE.MeshBasicMaterial).color;
    const at = glass.getWorldPosition(new THREE.Vector3());
    expect(lum(color)).toBeLessThan(0.85);

    lantern.interact();
    run(0.1);
    expect(lightSnapshot(scene)).toEqual(before);
    expect(lantern.prompt()).toBe('熄灭灯笼');
    expect(lum(color)).toBeGreaterThan(0.85);
    const lit = glints[glints.length - 1];
    expect(lit.intensity).toBeGreaterThan(0);
    expect(lit.pos.distanceTo(at)).toBeLessThan(0.05);
    expect(lit.i).toBeGreaterThanOrEqual(0);
    expect(lit.i).toBeLessThan(LANTERN_GLINTS);
    expect(used.has(lit.i), 'each lantern has its own glint').toBe(false);
    used.add(lit.i);

    lantern.interact();
    run(0.1);
    expect(lightSnapshot(scene)).toEqual(before);
    expect(lantern.prompt()).toBe('点亮灯笼');
    expect(lum(color)).toBeLessThan(0.85);
    const out = glints[glints.length - 1];
    expect(out.i).toBe(lit.i);
    expect(out.intensity).toBe(0);
  }
  props.dispose();
});

test('the lake draws up to four lantern glints after the Fresnel mix', () => {
  const sky = createSky();
  const lake = createLake(layout, sky.uniforms, new RippleRings(STARLAKE.ripples));
  const mat = lake.mesh.material as THREE.ShaderMaterial;
  const slots = mat.uniforms.uLanterns.value as THREE.Vector4[];
  expect(slots).toHaveLength(LANTERN_GLINTS);
  expect(LANTERN_GLINTS).toBe(4);
  for (const s of slots) expect(s.w).toBe(0);

  lake.setGlint(2, new THREE.Vector3(1, 2, 3), 1);
  expect(slots[2].toArray()).toEqual([1, 2, 3, 1]);
  lake.setGlint(2, new THREE.Vector3(1, 2, 3), 0);
  expect(slots[2].w).toBe(0);
  expect(() => lake.setGlint(4, new THREE.Vector3(), 1)).toThrow();
  expect(() => lake.setGlint(-1, new THREE.Vector3(), 1)).toThrow();

  const frag = mat.fragmentShader;
  const mixAt = frag.indexOf('vec3 col = mix( uDeep, refl, fresnel );');
  const glintAt = frag.indexOf('uLanterns[ i ]');
  expect(glintAt).toBeGreaterThan(mixAt);
  // A lit lantern's streak core clears the bloom threshold, like the lantern itself.
  expect(lum(mat.uniforms.uLanternGlow.value as THREE.Color)).toBeGreaterThan(0.85);
  lake.dispose();
  sky.mesh.geometry.dispose();
  (sky.mesh.material as THREE.Material).dispose();
});

test('at most three skipping stones are in flight', () => {
  const { props, spawns, run } = makeRig();
  const stones = item(props, '打个水漂');
  const flying = meshesNamed(props.group, 'starlake-skipping-stone');
  expect(flying).toHaveLength(3);
  expect(flying.filter((m) => m.visible)).toHaveLength(0);

  stones.interact();
  const launch = flying.find((m) => m.visible)!.position.clone();
  run(0.05);
  for (let k = 1; k < 5; k++) {
    stones.interact();
    // The 4th and 5th presses find no free stone: none of the three is snatched back to the hand.
    if (k >= 3) for (const m of flying) expect(m.position.distanceTo(launch), `press ${k + 1}`).toBeGreaterThan(0.2);
    run(0.05);
  }
  expect(flying.filter((m) => m.visible)).toHaveLength(3);
  expect(stones.prompt()).toBeNull();

  run(8);
  expect(flying.filter((m) => m.visible)).toHaveLength(0);
  expect(stones.prompt()).toBe('打个水漂');
  expect(spawns.length).toBeGreaterThanOrEqual(9);
  expect(spawns.length).toBeLessThanOrEqual(15);
  for (const s of spawns) expect(inLake(s.x, s.z), `ripple at ${s.x.toFixed(2)}, ${s.z.toFixed(2)}`).toBe(true);

  // One at a time: every throw bounces 3 to 5 times, one ripple per bounce, all on the lake.
  const counts = new Set<number>();
  for (let k = 0; k < 9; k++) {
    spawns.length = 0;
    stones.interact();
    run(6);
    expect(spawns.length, `throw ${k}`).toBeGreaterThanOrEqual(3);
    expect(spawns.length, `throw ${k}`).toBeLessThanOrEqual(5);
    for (const s of spawns) expect(inLake(s.x, s.z), `ripple at ${s.x.toFixed(2)}, ${s.z.toFixed(2)}`).toBe(true);
    counts.add(spawns.length);
  }
  expect(counts.size, 'bounce counts vary').toBeGreaterThan(1);
  props.dispose();
});

test('the pushed boat drifts out and comes back to its mooring', () => {
  const { props, spawns, run } = makeRig();
  const boat = item(props, '推一下小船');
  const [hull] = meshesNamed(props.group, 'starlake-boat-hull');
  expect(hull).toBeDefined();
  const mooring = hull.getWorldPosition(new THREE.Vector3());
  const p = new THREE.Vector3();
  const flat = (v: THREE.Vector3) => Math.hypot(v.x - mooring.x, v.z - mooring.z);

  boat.interact();
  let far = 0;
  let farAt = new THREE.Vector3();
  run(10, (t) => {
    if (t > 0.5 && t < 4) expect(boat.prompt(), 'no push while it is out').toBeNull();
    hull.getWorldPosition(p);
    if (flat(p) > far) {
      far = flat(p);
      farAt = p.clone();
    }
  });
  expect(far).toBeGreaterThan(2.5);
  expect(far).toBeLessThan(3.5);
  // Out along the jetty (toward the lake, -Z), not sideways.
  expect(farAt.z).toBeLessThan(mooring.z - 2.4);
  expect(Math.abs(farAt.x - mooring.x)).toBeLessThan(0.3);
  hull.getWorldPosition(p);
  expect(flat(p)).toBeLessThan(0.1);
  expect(boat.prompt()).toBe('推一下小船');

  // The bow leaves a ring every 0.6 s while it drifts, on the water.
  expect(spawns.length).toBeGreaterThanOrEqual(3);
  for (let i = 1; i < spawns.length; i++) expect(spawns[i].t - spawns[i - 1].t).toBeGreaterThanOrEqual(0.6 - 1e-9);
  for (const s of spawns) expect(inLake(s.x, s.z)).toBe(true);
  props.dispose();
});

test('pushing the boat again while it is out does not send it further', () => {
  const { props, run } = makeRig();
  const boat = item(props, '推一下小船');
  const [hull] = meshesNamed(props.group, 'starlake-boat-hull');
  const mooring = hull.getWorldPosition(new THREE.Vector3());
  const p = new THREE.Vector3();
  boat.interact();
  let far = 0;
  run(10, () => {
    boat.interact();
    hull.getWorldPosition(p);
    far = Math.max(far, Math.hypot(p.x - mooring.x, p.z - mooring.z));
  });
  expect(far).toBeLessThan(3.5);
  props.dispose();
});

test('the telescope shows one meteor and cannot be used while it is moving', () => {
  const { props, meteor, run } = makeRig();
  const scope = item(props, '看看星星');
  const [tube] = meshesNamed(scope.object, 'starlake-telescope-tube');
  expect(tube).toBeDefined();
  expect(meteor.w).toBe(0);

  scope.interact();
  expect(scope.prompt()).toBeNull();
  let lastProgress = -1;
  run(4, (t) => {
    if (t < 0.95) expect(meteor.w, `t=${t.toFixed(2)}`).toBe(0);
    if (t > 1.05 && t < 2.95) {
      expect(meteor.w, `t=${t.toFixed(2)}`).toBe(1);
      expect(meteor.z).toBeGreaterThan(lastProgress);
      expect(meteor.z).toBeGreaterThanOrEqual(0);
      expect(meteor.z).toBeLessThanOrEqual(1);
      lastProgress = meteor.z;
      expect(scope.prompt()).toBeNull();
    }
    if (Math.abs(t - 2) < DT / 2) {
      // The meteor crosses the patch of sky the tube points at.
      const q = tube.getWorldQuaternion(new THREE.Quaternion());
      const aim = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      const [az, el] = [meteor.x, meteor.y];
      const sky = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
      expect(aim.dot(sky)).toBeGreaterThan(0.99);
      expect(el).toBeGreaterThan(0.3);
    }
  });
  expect(lastProgress).toBeGreaterThan(0.9);
  expect(scope.prompt()).toBe('看看星星');
  expect(meteor.w).toBe(0);
  props.dispose();
});

test('the wind chime swings with staggered tubes and stays bounded when hit repeatedly', () => {
  const { props, run } = makeRig();
  const chime = item(props, '碰一下风铃');
  const tubes = meshesNamed(chime.object, 'starlake-chime-tube');
  expect(tubes.length).toBeGreaterThanOrEqual(4);
  const tilt = (m: THREE.Mesh) => {
    const r = m.parent!.rotation;
    return Math.hypot(r.x, r.z);
  };
  chime.interact();
  run(0.4);
  const angles = tubes.map((m) => m.parent!.rotation.x + m.parent!.rotation.z);
  expect(Math.max(...tubes.map(tilt))).toBeGreaterThan(0.1);
  expect(new Set(angles.map((a) => a.toFixed(3))).size, 'tubes out of phase').toBe(tubes.length);

  // Mashed: twice every frame for four seconds.
  let maxTilt = 0;
  for (let f = 0; f < 240; f++) {
    chime.interact();
    chime.interact();
    run(DT, () => {
      for (const m of tubes) maxTilt = Math.max(maxTilt, tilt(m));
    });
  }
  expect(maxTilt).toBeLessThan(0.75);
  props.dispose();
});

test('every interactable is reachable: some standing point within reach sees it unoccluded', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  const { jetty } = layout;
  // Standing ground only: points in the lake (outside the jetty) get an impossible height, so they never count.
  const standAt = (x: number, z: number) =>
    inLake(x, z) && !(Math.abs(x - jetty.from[0]) <= jetty.width / 2 && z <= jetty.from[1] && z >= jetty.to[1])
      ? 1000
      : layout.heightAt(x, z);
  const zones: Zone[] = [
    { x0: -8, x1: 14, z0: 29, z1: 39, step: 0.5 },                                                 // north shore by the boathouse
    { x0: jetty.from[0] - 1, x1: jetty.from[0] + 1, z0: jetty.to[1] + 0.4, z1: jetty.from[1], step: 0.5 }, // the jetty
    { x0: -36, x1: 36, z0: -36, z1: 36, step: 1.5 },                                               // the shore all round
  ];
  expectReachable(scene, zones, standAt);
  scene.dispose();
});

test('from the jetty, aiming at the boat hull past the invisible rail picks the boat', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  scene.scene.updateMatrixWorld(true);
  const boat = scene.interactables.find((it) => it.prompt() === '推一下小船')!;
  const hull = scene.scene.getObjectByName('starlake-boat-hull') as THREE.Mesh;
  const centre = new THREE.Box3().setFromObject(hull).getCenter(new THREE.Vector3());

  // Standing on the deck against the east rail, level with the hull.
  const { jetty } = layout;
  const x = jetty.from[0] + jetty.width / 2 - PLAYER.capsuleRadius - 0.05;
  const ground = scene.physics.castRayDown(x, centre.z, jetty.deckY + 2)!;
  expect(ground).toBeCloseTo(jetty.deckY, 2);
  expect(centre.z).toBeGreaterThan(jetty.to[1]);
  const eye = new THREE.Vector3(x, ground + PLAYER.eyeHeight, centre.z);

  // The line of sight crosses the invisible rail guard, which an ordinary ray would stop at.
  const dir = centre.clone().sub(eye);
  const blocked = scene.physics.castRay(eye, dir, dir.length());
  expect(blocked).not.toBeNull();
  expect(blocked!).toBeLessThan(dir.length() - 0.5);

  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  camera.position.copy(eye);
  camera.lookAt(centre);
  camera.updateMatrixWorld(true);
  const prompts: Array<string | null> = [];
  const sys = new InteractionSystem({ setPrompt: (t) => prompts.push(t) });
  expect(sys.update(camera, scene.physics, scene.interactables, false, true)).toBe(boat);
  expect(prompts.at(-1)).toBe('推一下小船');
  scene.dispose();
});

test('every interactable mesh owns its material', () => {
  const { props } = makeRig();
  const itemMats = new Map<THREE.Material, number>();
  const itemMeshes = new Set<THREE.Mesh>();

  props.interactables.forEach((it, idx) => {
    it.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.name === 'outline') return;
      itemMeshes.add(m);
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const prev = itemMats.get(mat);
        expect(prev === undefined || prev === idx, `material shared between interactables ${prev} and ${idx}`).toBe(true);
        itemMats.set(mat, idx);
      }
    });
  });

  props.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name === 'outline' || itemMeshes.has(m)) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      expect(itemMats.has(mat), 'interactable material shared with a static mesh').toBe(false);
    }
  });
  props.dispose();
});

test('the whole lake stays within budget after adding props', async () => {
  const scene = new StarlakeScene();
  await scene.load(makeCtx());
  const { drawCalls, triangles, shadowLights } = sceneBudget(scene.scene);
  let points = 0;
  scene.scene.traverse((o) => {
    if ((o as THREE.Points).isPoints) points++;
  });
  expect(shadowLights).toBe(1);
  expect(drawCalls + points).toBeLessThanOrEqual(STARLAKE.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(STARLAKE.maxTriangles);
  // The props are in the scene: the lanterns, the boat and the telescope are interactable.
  for (const prompt of ['点亮灯笼', '推一下小船', '打个水漂', '看看星星', '碰一下风铃']) {
    expect(scene.interactables.some((it) => it.prompt() === prompt), prompt).toBe(true);
  }
  scene.dispose();
});
