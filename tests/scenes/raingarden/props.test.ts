import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { INTERIOR, PLAYER, RAINGARDEN } from '../../../src/config';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import { RaingardenScene } from '../../../src/scenes/raingarden/RaingardenScene';
import { ARCH_LEG, ARCH_RISE } from '../../../src/scenes/raingarden/garden';
import { createRaingardenLayout } from '../../../src/scenes/raingarden/layout';
import { createRaingardenProps } from '../../../src/scenes/raingarden/props';
import type { RoomBuild } from '../../../src/scenes/RoomBuild';
import { RippleRings } from '../../../src/scenes/world/ripples';
import { expectReachable, isReachable, lightSnapshot, makeCtx, sceneBudget, type Zone } from '../../helpers/worldChecks';

beforeAll(async () => {
  await initPhysics();
});

const layout = createRaingardenLayout(RAINGARDEN.seed);
const DT = 1 / 60;
const PROMPTS = ['推开天窗', '摇一摇花枝', '拨一下荷叶', '敲敲鸟屋', '转一下小风车', '点亮园灯'];

interface Rig {
  props: RoomBuild;
  spawns: Array<{ x: number; z: number; t: number }>;
  /** Steps the props `seconds` forward at 60 Hz; `each` runs after every frame. */
  run(seconds: number, each?: (t: number) => void): void;
}

function makeRig(): Rig {
  const ripples = new RippleRings(RAINGARDEN.ripples);
  const spawns: Rig['spawns'] = [];
  let elapsed = 0;
  const spawn = ripples.spawn.bind(ripples);
  ripples.spawn = (x: number, z: number, strength?: number) => {
    spawns.push({ x, z, t: elapsed });
    spawn(x, z, strength);
  };
  const props = createRaingardenProps(layout, ripples);
  props.group.updateMatrixWorld(true);
  return {
    props,
    spawns,
    run(seconds, each) {
      for (let f = 0; f < Math.round(seconds / DT); f++) {
        elapsed += DT;
        ripples.update(elapsed);
        props.update(DT, elapsed);
        props.group.updateMatrixWorld(true);
        each?.(elapsed);
      }
    },
  };
}

function items(props: RoomBuild, prompt: string) {
  return props.interactables.filter((it) => it.prompt() === prompt);
}

function item(props: RoomBuild, prompt: string) {
  const [found] = items(props, prompt);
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

function centreOf(o: THREE.Object3D): THREE.Vector3 {
  return new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
}

/** The shared water-drop burst: live particles (alpha > 0) and their positions. */
function drops(props: RoomBuild): { points: THREE.Points; live: THREE.Vector3[]; alphas: number[] } {
  const points = props.group.getObjectByName('raingarden-drops') as THREE.Points;
  expect(points?.isPoints, 'the drops are one Points').toBe(true);
  const pos = points.geometry.getAttribute('position');
  const alpha = points.geometry.getAttribute('aAlpha');
  const live: THREE.Vector3[] = [];
  const alphas: number[] = [];
  for (let i = 0; i < alpha.count; i++) {
    if (alpha.getX(i) <= 0) continue;
    live.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
    alphas.push(alpha.getX(i));
  }
  return { points, live, alphas };
}

const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const meanY = (v: THREE.Vector3[]) => v.reduce((a, p) => a + p.y, 0) / v.length;

test('the garden has between 5 and 10 interactables (the return door not counted)', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  const own = scene.interactables.filter((it) => it.prompt() !== '城堡那边正在准备…');
  expect(own.length).toBeGreaterThanOrEqual(5);
  expect(own.length).toBeLessThanOrEqual(10);
  expect(own.length).toBe(10);
  for (const prompt of ['推开温室门', '坐一会儿', '种下一颗花种', ...PROMPTS]) {
    expect(own.some((it) => it.prompt() === prompt), prompt).toBe(true);
  }
  expect(own.filter((it) => it.prompt() === '摇一摇花枝')).toHaveLength(2);
  scene.dispose();

  // Where they are: the vent on the greenhouse roof, the lily pad on the pond, the pinwheel in a bed, the birdhouse
  // on a tree, the lamp switch by the shed door, one branch on a shrub by a path and one on the rose arch.
  const { props } = makeRig();
  const vent = centreOf(item(props, '推开天窗').object);
  const { interior } = layout.greenhouse;
  expect(vent.x).toBeGreaterThan(interior.min.x);
  expect(vent.x).toBeLessThan(interior.max.x);
  expect(vent.y).toBeGreaterThan(layout.greenhouse.eaveHeight + 0.6);
  expect(Math.abs(vent.z - (interior.min.z + interior.max.z) / 2)).toBeLessThan(1.5);

  const pad = centreOf(item(props, '拨一下荷叶').object);
  expect(Math.hypot(pad.x - layout.pond.center[0], pad.z - layout.pond.center[1])).toBeLessThan(layout.pond.radius);
  expect(Math.abs(pad.y - layout.pond.waterY)).toBeLessThan(0.2);

  const wheel = centreOf(item(props, '转一下小风车').object);
  expect(layout.flowerBeds.some((b) => Math.hypot(wheel.x - b.center[0], wheel.z - b.center[1]) < b.radius)).toBe(true);

  const house = centreOf(item(props, '敲敲鸟屋').object);
  expect(layout.trees.some((t) => Math.hypot(house.x - t.x, house.z - t.z) < 1)).toBe(true);
  expect(house.y - layout.heightAt(house.x, house.z)).toBeGreaterThan(1.2);

  const sw = centreOf(item(props, '点亮园灯').object);
  const [rx, , rz] = layout.returnDoor.position;
  expect(Math.hypot(sw.x - rx, sw.z - rz)).toBeLessThan(2);

  const [shrubBranch, archSpray] = [...items(props, '摇一摇花枝')]
    .sort((a, b) => Math.abs(centreOf(a.object).z - layout.arbour.center[1]) - Math.abs(centreOf(b.object).z - layout.arbour.center[1]))
    .reverse();
  const onShrub = centreOf(shrubBranch.object);
  const onArch = centreOf(archSpray.object);
  expect(layout.shrubs.some((s) => Math.hypot(onShrub.x - s.x, onShrub.z - s.z) < s.radius + 1.5)).toBe(true);
  expect(layout.gravelDistance(onShrub.x, onShrub.z)).toBeLessThan(4);
  expect(Math.abs(onArch.x - layout.arbour.center[0])).toBeLessThan(layout.arbour.span / 2 + 0.3);
  expect(Math.abs(onArch.z - layout.arbour.center[1])).toBeLessThan(1);

  // The spray hangs from the arch's curved top rail (the same dimensions garden.ts builds it with), above head height.
  const hook = archSpray.object.getWorldPosition(new THREE.Vector3());
  const half = layout.arbour.span / 2;
  const u = (hook.x - layout.arbour.center[0]) / half;
  expect(Math.abs(u)).toBeLessThan(1);
  const rail = ARCH_LEG + Math.sqrt(1 - u * u) * half * ARCH_RISE;
  expect(Math.abs(hook.y - rail), 'hung from the rail').toBeLessThan(0.08);
  const sprayBox = new THREE.Box3().setFromObject(archSpray.object);
  expect(sprayBox.max.y).toBeLessThan(rail + 0.1);
  expect(sprayBox.min.y, 'clear of the head').toBeGreaterThan(PLAYER.eyeHeight + 0.4);
  // Its water starts in the spray, under the rail.
  archSpray.interact();
  const shed = drops(props).live;
  expect(shed.length).toBeGreaterThanOrEqual(40);
  expect(meanY(shed)).toBeLessThan(rail);
  expect(meanY(shed)).toBeGreaterThan(sprayBox.min.y - 0.2);
  props.dispose();
});

test('the birdhouse walk ends a few metres in front of the birdhouse', () => {
  const { props } = makeRig();
  const house = item(props, '敲敲鸟屋').object;
  const c = centreOf(house);
  const walk = layout.paths.birdhouse;
  const [ex, ey, ez] = walk[walk.length - 1];
  const [px, , pz] = walk[walk.length - 2];
  expect(Math.hypot(c.x - ex, c.y - (ey + PLAYER.eyeHeight), c.z - ez)).toBeLessThanOrEqual(4);
  const to = new THREE.Vector2(c.x - ex, c.z - ez).normalize();
  const heading = new THREE.Vector2(ex - px, ez - pz).normalize();
  expect(heading.dot(to), 'the last leg heads for it').toBeGreaterThan(Math.cos(Math.PI / 4));
  // __goPlace leaves the player at yaw 0, facing -Z: straight at it.
  expect(new THREE.Vector2(0, -1).dot(to), 'ahead at yaw 0').toBeGreaterThan(Math.cos(Math.PI / 4));
  // The hole (local +Z) faces the walk's end.
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(house.getWorldQuaternion(new THREE.Quaternion()));
  expect(new THREE.Vector2(front.x, front.z).normalize().dot(to)).toBeLessThan(-0.9);
  props.dispose();
});

test('the roof vent pushes both panels up and out, and closes them again', () => {
  const { props, run } = makeRig();
  const vent = item(props, '推开天窗');
  const panels = meshesNamed(vent.object, 'raingarden-roof-vent-frame');
  expect(panels).toHaveLength(2);
  const { interior } = layout.greenhouse;
  const ridgeZ = (interior.min.z + interior.max.z) / 2;
  /** The panel's free (down-slope) edge: the far end of its frame along its local +Z. */
  const edge = (p: THREE.Mesh) => {
    p.geometry.computeBoundingBox();
    const b = p.geometry.boundingBox!;
    return p.localToWorld(new THREE.Vector3(0, (b.min.y + b.max.y) / 2, b.max.z));
  };
  const shut = panels.map(edge);
  const sides = shut.map((e) => Math.sign(e.z - ridgeZ));
  expect([...sides].sort()).toEqual([-1, 1]);

  vent.interact();
  run(1);
  expect(vent.prompt()).toBe('关上天窗');
  panels.forEach((p, i) => {
    const e = edge(p);
    expect(e.y, `panel ${i} lifted`).toBeGreaterThan(shut[i].y + 0.3);
    expect(Math.sign(e.z - ridgeZ), `panel ${i} still on its own slope`).toBe(sides[i]);
  });

  vent.interact();
  run(1);
  expect(vent.prompt()).toBe('推开天窗');
  panels.forEach((p, i) => expect(edge(p).distanceTo(shut[i]), `panel ${i} shut`).toBeLessThan(1e-3));
  props.dispose();
});

test('shaking a branch swings it and drops water that falls and fades', () => {
  const { props, run } = makeRig();
  const branches = items(props, '摇一摇花枝');
  expect(branches).toHaveLength(2);
  expect(drops(props).live).toHaveLength(0);

  for (const branch of branches) {
    const rest = branch.object.quaternion.clone();
    const at = centreOf(branch.object);
    branch.interact();
    const fresh = drops(props);
    // 40 water drops and a few petals, all shaken off this branch.
    expect(fresh.live.length).toBeGreaterThanOrEqual(40);
    expect(fresh.live.length).toBeLessThanOrEqual(50);
    for (const p of fresh.live) expect(p.distanceTo(at), 'a drop starts at the branch').toBeLessThan(1.2);
    const startY = meanY(fresh.live);
    const startAlpha = Math.max(...fresh.alphas);

    let swung = 0;
    run(0.6, () => {
      swung = Math.max(swung, branch.object.quaternion.angleTo(rest));
    });
    expect(swung, 'the branch swings').toBeGreaterThan(0.08);
    const mid = drops(props);
    expect(mid.live.length).toBeGreaterThanOrEqual(40);
    expect(meanY(mid.live)).toBeLessThan(startY - 0.8);
    expect(Math.max(...mid.alphas)).toBeLessThan(startAlpha);

    run(0.7);
    expect(drops(props).live, 'every drop has faded').toHaveLength(0);
    run(5);
    expect(branch.object.quaternion.angleTo(rest), 'the branch comes to rest').toBeLessThan(0.01);
  }

  // Mashed: twice every frame for three seconds. The pool and the swing both stay bounded.
  const [branch] = branches;
  const rest = branch.object.quaternion.clone();
  let most = 0;
  let maxSwing = 0;
  for (let f = 0; f < 180; f++) {
    branch.interact();
    branch.interact();
    run(DT);
    most = Math.max(most, drops(props).live.length);
    maxSwing = Math.max(maxSwing, branch.object.quaternion.angleTo(rest));
  }
  expect(most).toBeLessThanOrEqual(120);
  expect(maxSwing).toBeLessThan(0.6);
  props.dispose();
});

test('the bird hides again and cannot be knocked out twice at once', () => {
  const { props, run } = makeRig();
  const house = item(props, '敲敲鸟屋');
  const bird = house.object.getObjectByName('raingarden-bird') as THREE.Mesh;
  expect(bird?.isMesh).toBe(true);
  const visible = () => {
    for (let o: THREE.Object3D | null = bird; o; o = o.parent) if (!o.visible) return false;
    return true;
  };
  expect(visible()).toBe(false);
  const holder = bird.parent!;
  const restPos = holder.position.clone();

  house.interact();
  expect(house.prompt()).toBeNull();
  let out = 0;
  let minYaw = 0;
  let maxYaw = 0;
  let knockedAgain = false;
  run(1.55, (t) => {
    expect(house.prompt(), `t=${t.toFixed(2)}`).toBeNull();
    if (t > 0.4 && t < 1.2) {
      expect(visible(), `out at t=${t.toFixed(2)}`).toBe(true);
      out = Math.max(out, holder.position.distanceTo(restPos));
      minYaw = Math.min(minYaw, holder.rotation.y);
      maxYaw = Math.max(maxYaw, holder.rotation.y);
    }
    if (t > 0.6 && !knockedAgain) {
      knockedAgain = true;
      house.interact(); // ignored: the bird is already out
    }
  });
  expect(out, 'pokes its head out').toBeGreaterThan(0.05);
  expect(minYaw, 'looks one way').toBeLessThan(-0.2);
  expect(maxYaw, 'and the other').toBeGreaterThan(0.2);
  // 1.6 s after the first knock it is back inside: the second knock restarted nothing.
  run(0.1);
  expect(visible()).toBe(false);
  expect(house.prompt()).toBe('敲敲鸟屋');

  house.interact();
  run(0.5);
  expect(visible()).toBe(true);
  props.dispose();
});

test('garden lamps toggle without adding or hiding lights', () => {
  const { props, run } = makeRig();
  const scene = new THREE.Scene();
  scene.add(props.group);
  for (const l of props.lights) scene.add(l);
  const before = lightSnapshot(scene);

  const glass = meshesNamed(props.group, 'raingarden-lamp-glass');
  expect(glass).toHaveLength(5);
  // The lamps line a path, away from the switch.
  for (const g of glass) {
    const p = g.getWorldPosition(new THREE.Vector3());
    expect(layout.gravelDistance(p.x, p.z), 'lamp by a path').toBeLessThan(3);
    expect(p.y).toBeGreaterThan(1);
  }
  const colors = glass.map((g) => (g.material as THREE.MeshBasicMaterial).color);
  for (const c of colors) expect(lum(c)).toBeLessThan(0.85);

  const sw = item(props, '点亮园灯');
  expect(items(props, '点亮园灯')).toHaveLength(1);
  // The lamps are not interactables themselves.
  for (const g of glass) {
    for (const it of props.interactables) {
      let under = false;
      it.object.traverse((o) => {
        if (o === g) under = true;
      });
      expect(under).toBe(false);
    }
  }

  sw.interact();
  run(0.3);
  expect(lightSnapshot(scene)).toEqual(before);
  expect(sw.prompt()).toBe('熄灭园灯');
  for (const c of colors) expect(lum(c)).toBeGreaterThan(0.85);

  sw.interact();
  run(0.3);
  expect(lightSnapshot(scene)).toEqual(before);
  expect(sw.prompt()).toBe('点亮园灯');
  for (const c of colors) expect(lum(c)).toBeLessThan(0.85);
  props.dispose();
});

test('the lily pad spills a ripple onto the pond', () => {
  const { props, spawns, run } = makeRig();
  const pad = item(props, '拨一下荷叶');
  const rest = pad.object.getWorldQuaternion(new THREE.Quaternion());
  const at = centreOf(pad.object);
  const [pcx, pcz] = layout.pond.center;

  pad.interact();
  expect(pad.prompt(), 'busy while it tips').toBeNull();
  let tilt = 0;
  run(2, () => {
    tilt = Math.max(tilt, pad.object.getWorldQuaternion(new THREE.Quaternion()).angleTo(rest));
  });
  expect(tilt, 'one side lifts').toBeGreaterThan(0.2);
  expect(pad.object.getWorldQuaternion(new THREE.Quaternion()).angleTo(rest), 'and falls back').toBeLessThan(0.01);
  expect(pad.prompt()).toBe('拨一下荷叶');

  expect(spawns).toHaveLength(1);
  const [s] = spawns;
  expect(Math.hypot(s.x - pcx, s.z - pcz), 'on the water').toBeLessThan(layout.pond.radius - 0.1);
  expect(Math.hypot(s.x - at.x, s.z - at.z), 'where the water slid off').toBeLessThan(1);
  expect(s.t).toBeGreaterThan(0.1);

  // Knocking it while it tips does nothing.
  spawns.length = 0;
  pad.interact();
  run(0.2);
  pad.interact();
  run(2);
  expect(spawns).toHaveLength(1);
  props.dispose();
});

test('every interactable is reachable: some standing point within reach sees it unoccluded', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  // Open the greenhouse door: the zones include the greenhouse interior.
  const door = scene.interactables.find((it) => it.prompt() === '推开温室门')!;
  door.interact();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);
  const feet = new THREE.Vector3(0, 0, -30);
  for (let i = 0, t = 0; i < Math.round((INTERIOR.doorSwingTime + 0.2) / DT); i++) {
    t += DT;
    scene.physics.step(DT);
    scene.update({ dt: DT, elapsed: t, player: feet, camera });
  }
  expect(scene.interactables.some((it) => it.prompt() === '关上温室门')).toBe(true);

  const { interior } = layout.greenhouse;
  const [, , rz] = layout.returnDoor.position;
  const house = scene.interactables.find((it) => it.prompt() === '敲敲鸟屋')!;
  const hc = centreOf(house.object);
  const zones: Zone[] = [
    { x0: interior.min.x + 0.3, x1: interior.max.x - 0.3, z0: interior.min.z + 0.3, z1: interior.max.z - 0.3, step: 0.4 },
    { x0: -3, x1: 3, z0: interior.min.z - 3, z1: interior.min.z - 0.5, step: 0.4 },     // before the greenhouse
    { x0: -3, x1: 3, z0: rz + 0.6, z1: rz + 4, step: 0.35 },                            // by the shed door
    { x0: -12, x1: 12, z0: -44, z1: -12, step: 0.5 },                                   // the south path, arch, beds
    { x0: -10, x1: 10, z0: -10, z1: 10, step: 0.5 },                                    // round the pond
    { x0: hc.x - 4, x1: hc.x + 4, z0: hc.z - 4, z1: hc.z + 4, step: 0.4 },               // under the birdhouse
  ];
  expectReachable(scene, zones, layout.heightAt);

  // The vent is reached from inside the greenhouse only: from nowhere round the outside of the glass.
  const vent = scene.interactables.find((it) => it.prompt() === '推开天窗')!;
  expect(vent.reach).toBe(3.5);
  const g = { x0: interior.min.x - 0.1, x1: interior.max.x + 0.1, z0: layout.greenhouse.door.position[2], z1: interior.max.z + 0.1 };
  const outside: Zone[] = [
    { x0: g.x0 - 3, x1: g.x1 + 3, z0: g.z0 - 4, z1: g.z0 - 0.3, step: 0.3 },     // in front
    { x0: g.x0 - 3, x1: g.x0 - 0.3, z0: g.z0 - 0.3, z1: g.z1 + 3, step: 0.3 },   // west side
    { x0: g.x1 + 0.3, x1: g.x1 + 3, z0: g.z0 - 0.3, z1: g.z1 + 3, step: 0.3 },   // east side
    { x0: g.x0 - 0.3, x1: g.x1 + 0.3, z0: g.z1 + 0.3, z1: g.z1 + 3, step: 0.3 }, // behind
  ];
  expect(isReachable(scene, vent, outside, layout.heightAt), 'the vent is out of reach from outside').toBe(false);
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
  expect(itemMeshes.size).toBeGreaterThanOrEqual(props.interactables.length);

  props.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name === 'outline' || itemMeshes.has(m)) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      expect(itemMats.has(mat), `interactable material shared with the static mesh ${m.name}`).toBe(false);
    }
  });
  props.dispose();
});

test('the whole garden stays within budget after adding props', async () => {
  const scene = new RaingardenScene();
  await scene.load(makeCtx());
  const { drawCalls, triangles, shadowLights } = sceneBudget(scene.scene);
  let points = 0;
  scene.scene.traverse((o) => {
    if ((o as THREE.Points).isPoints) points++;
  });
  expect(points, 'one Points for the drops and petals, one for the season drift (L6)').toBe(2);
  expect(shadowLights).toBe(1);
  expect(drawCalls + points).toBeLessThanOrEqual(RAINGARDEN.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(RAINGARDEN.maxTriangles);
  for (const prompt of PROMPTS) {
    expect(scene.interactables.some((it) => it.prompt() === prompt), prompt).toBe(true);
  }
  scene.dispose();
});
