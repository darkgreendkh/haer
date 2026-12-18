import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { PORTAL, SNOWPEAK } from '../../../src/config';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import type { RoomBuild } from '../../../src/scenes/RoomBuild';
import { SnowpeakScene } from '../../../src/scenes/snowpeak/SnowpeakScene';
import { createSnowpeakLayout } from '../../../src/scenes/snowpeak/layout';
import { createSnowpeakProps } from '../../../src/scenes/snowpeak/props';
import { WIND_DIR, type Wind, createWind } from '../../../src/scenes/snowpeak/wind';
import { expectReachable, lightSnapshot, makeCtx, sceneBudget, type Zone } from '../../helpers/worldChecks';

beforeAll(async () => {
  await initPhysics();
});

const layout = createSnowpeakLayout(SNOWPEAK.seed);
const DT = 1 / 60;
const PROMPTS = ['敲响山顶的铃', '滚个雪球', '拔出冰镐', '往石堆上添一块石头', '点亮提灯', '摇一摇松枝', '推一下雪橇'];
/** The hut's front (door) wall: the deck runs south from it, the return door is in it. */
const HUT_FRONT_Z = layout.hut.center[2] - layout.hut.size[2] / 2;

interface Rig {
  props: RoomBuild;
  wind: Wind;
  /** Steps the wind and the props `seconds` forward at 60 Hz; `each` runs after every frame. */
  run(seconds: number, each?: (t: number) => void): void;
}

function makeRig(): Rig {
  const wind = createWind();
  const props = createSnowpeakProps(layout, wind);
  props.group.updateMatrixWorld(true);
  let elapsed = 0;
  return {
    props,
    wind,
    run(seconds, each) {
      for (let f = 0; f < Math.round(seconds / DT); f++) {
        elapsed += DT;
        wind.update(DT);
        props.update(DT, elapsed);
        props.group.updateMatrixWorld(true);
        each?.(elapsed);
      }
    },
  };
}

function item(props: RoomBuild, prompt: string) {
  const found = props.interactables.find((it) => it.prompt() === prompt);
  if (!found) throw new Error(`no interactable prompting ${prompt}`);
  return found;
}

function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

function meshesNamed(root: THREE.Object3D, prefix: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.name.startsWith(prefix)) out.push(m);
  });
  return out;
}

function boxOf(o: THREE.Object3D): THREE.Box3 {
  o.updateMatrixWorld(true);
  const box = new THREE.Box3();
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh && m.name !== 'outline' && shown(m)) box.expandByObject(m);
  });
  return box;
}

function centreOf(o: THREE.Object3D): THREE.Vector3 {
  return boxOf(o).getCenter(new THREE.Vector3());
}

/** The shared snow burst: live particles (alpha > 0). */
function snow(props: RoomBuild): { points: THREE.Points; live: THREE.Vector3[] } {
  const points = props.group.getObjectByName('snowpeak-snow') as THREE.Points;
  expect(points?.isPoints, 'the snow is one Points').toBe(true);
  const pos = points.geometry.getAttribute('position');
  const alpha = points.geometry.getAttribute('aAlpha');
  const live: THREE.Vector3[] = [];
  for (let i = 0; i < alpha.count; i++) {
    if (alpha.getX(i) > 0) live.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
  }
  return { points, live };
}

const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const mean = (v: THREE.Vector3[]) => v.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(v.length);

/** No collider box contains the point (x, z) in plan, within `margin` metres. */
function clearOfColliders(props: RoomBuild, x: number, z: number, margin: number): boolean {
  return (props.colliders ?? []).every((c) => Math.abs(c.center[0] - x) > c.size[0] / 2 + margin
    || Math.abs(c.center[2] - z) > c.size[2] / 2 + margin);
}

test('the summit has between 5 and 10 interactables (the return door not counted)', async () => {
  const scene = new SnowpeakScene();
  await scene.load(makeCtx());
  const own = scene.interactables.filter((it) => it.prompt() !== '城堡那边正在准备…');
  expect(own.length).toBeGreaterThanOrEqual(5);
  expect(own.length).toBeLessThanOrEqual(10);
  expect(own.length).toBe(8);
  for (const prompt of ['坐一会儿', ...PROMPTS]) expect(own.some((it) => it.prompt() === prompt), prompt).toBe(true);
  scene.dispose();

  // Where they are.
  const { props } = makeRig();
  const [sx, sy, sz] = layout.summit;
  const bell = centreOf(item(props, '敲响山顶的铃').object);
  expect(Math.hypot(bell.x - sx, bell.z - sz), 'the bell hangs in the summit frame').toBeLessThan(0.3);
  expect(bell.y - sy).toBeGreaterThan(1.9);
  expect(bell.y - sy).toBeLessThan(2.6);

  const [hx, , hz] = layout.hut.center;
  const nearHut = (p: THREE.Vector3, d: number) => Math.hypot(p.x - hx, p.z - hz) < d;
  const snowman = centreOf(item(props, '滚个雪球').object);
  expect(nearHut(snowman, 12), 'the snowman patch is by the hut').toBe(true);
  expect(layout.isSnow(snowman.x, snowman.z), 'on the snow').toBe(true);

  const axe = item(props, '拔出冰镐').object.getWorldPosition(new THREE.Vector3());
  expect(Math.abs(axe.x - layout.returnDoor.position[0]), 'in front of the door').toBeLessThan(2.5);
  expect(axe.z).toBeLessThan(layout.hut.deck.min.z);
  expect(axe.z).toBeGreaterThan(layout.hut.deck.min.z - 1.5);
  expect(layout.isSnow(axe.x, axe.z), 'in the snow').toBe(true);

  const cairn = centreOf(item(props, '往石堆上添一块石头').object);
  expect(Math.hypot(cairn.x - layout.cairnSpot[0], cairn.z - layout.cairnSpot[1])).toBeLessThan(0.5);

  const lantern = centreOf(item(props, '点亮提灯').object);
  expect(Math.abs(lantern.z - HUT_FRONT_Z), 'hung on the hut front wall').toBeLessThan(0.6);
  expect(lantern.z).toBeLessThan(HUT_FRONT_Z);
  expect(Math.abs(lantern.x - hx)).toBeLessThan(layout.hut.size[0] / 2);
  expect(lantern.y).toBeGreaterThan(1.3);

  const pine = centreOf(item(props, '摇一摇松枝').object);
  expect(nearHut(pine, 12), 'the pine is by the hut').toBe(true);

  const sled = centreOf(item(props, '推一下雪橇').object);
  expect(Math.hypot(sled.x - layout.sledRun.from[0], sled.z - layout.sledRun.from[1]), 'at the top of the run').toBeLessThan(0.8);

  // The sled, the ice axe and the snowman have no colliders; the cairn has.
  expect(clearOfColliders(props, sled.x, sled.z, 0.3), 'sled').toBe(true);
  expect(clearOfColliders(props, axe.x, axe.z, 0.3), 'ice axe').toBe(true);
  expect(clearOfColliders(props, snowman.x, snowman.z, 0.3), 'snowman').toBe(true);
  expect(clearOfColliders(props, cairn.x, cairn.z, 0), 'cairn').toBe(false);
  props.dispose();
});

test('ringing the bell starts a gust and throws up snow', () => {
  const { props, wind, run } = makeRig();
  const bell = item(props, '敲响山顶的铃');
  const { points } = snow(props);
  expect(points.geometry.getAttribute('position').count, 'one pool of 160').toBe(160);
  const mat = points.material as THREE.ShaderMaterial;
  expect(mat.fragmentShader).toContain('#include <tonemapping_fragment>');
  const rest = bell.object.quaternion.clone();
  expect(wind.strength.value).toBe(1);

  bell.interact();
  const thrown = snow(props).live;
  expect(thrown).toHaveLength(80);
  // From the snow round the frame on the summit.
  const [sx, sy, sz] = layout.summit;
  const at = mean(thrown);
  expect(Math.hypot(at.x - sx, at.z - sz)).toBeLessThan(2);
  expect(at.y).toBeGreaterThan(sy);
  expect(at.y).toBeLessThan(sy + 2.5);

  let swung = 0;
  run(0.5, () => {
    swung = Math.max(swung, bell.object.quaternion.angleTo(rest));
  });
  expect(wind.strength.value).toBeGreaterThan(2.5);
  expect(swung, 'the bell swings').toBeGreaterThan(0.15);
  const { live } = snow(props);
  expect(live.length).toBeGreaterThan(0);
  // Carried off to one side by the wind: well along the wind, little across it.
  run(1);
  const drift = mean(snow(props).live).sub(at);
  const along = drift.x * WIND_DIR.x + drift.z * WIND_DIR.z;
  const across = Math.abs(drift.x * WIND_DIR.z - drift.z * WIND_DIR.x);
  expect(along).toBeGreaterThan(3);
  expect(across).toBeLessThan(along / 3);
  run(1.1);
  expect(snow(props).live, 'all settled after 2.5 s').toHaveLength(0);
  run(SNOWPEAK.gustTime);
  expect(wind.strength.value, 'the gust dies down').toBe(1);
  run(6);
  expect(bell.object.quaternion.angleTo(rest), 'the bell comes to rest').toBeLessThan(0.01);

  // Mashed: twice every frame for three seconds. The pool, the wind and the swing all stay bounded.
  let most = 0;
  let strongest = 0;
  let widest = 0;
  for (let f = 0; f < 180; f++) {
    bell.interact();
    bell.interact();
    run(DT);
    most = Math.max(most, snow(props).live.length);
    strongest = Math.max(strongest, wind.strength.value);
    widest = Math.max(widest, bell.object.quaternion.angleTo(rest));
  }
  expect(most).toBeLessThanOrEqual(160);
  expect(strongest).toBeLessThanOrEqual(3);
  expect(widest).toBeLessThan(0.7);
  props.dispose();
});

test('the snowman grows in three stages and is knocked down by the fourth press', () => {
  const { props, run } = makeRig();
  const snowman = item(props, '滚个雪球');
  const balls = () => meshesNamed(snowman.object, 'snowpeak-snowman-ball').filter(shown);
  const ground = layout.heightAt(centreOf(snowman.object).x, centreOf(snowman.object).z);
  expect(balls()).toHaveLength(0);

  const stages: Array<[string, string]> = [['滚个雪球', '再滚一个'], ['再滚一个', '给雪人安个头'], ['给雪人安个头', '推倒雪人']];
  let top = ground;
  stages.forEach(([before, after], k) => {
    expect(snowman.prompt()).toBe(before);
    snowman.interact();
    expect(snowman.prompt(), 'busy while it grows').toBeNull();
    snowman.interact(); // ignored while it grows
    run(0.1);
    const small = boxOf(balls()[k]);
    expect(balls()).toHaveLength(k + 1);
    run(0.6);
    const big = boxOf(balls()[k]);
    expect(big.max.y - big.min.y, `ball ${k} grows from small to big`).toBeGreaterThan(2 * (small.max.y - small.min.y));
    expect(big.min.y, `ball ${k} sits on what is below it`).toBeLessThan(top + 0.05);
    expect(big.max.y).toBeGreaterThan(top + 0.2);
    top = big.max.y;
    expect(snowman.prompt()).toBe(after);
  });
  // A head with stone eyes and stick arms.
  expect(meshesNamed(snowman.object, 'snowpeak-snowman-eyes').filter(shown)).toHaveLength(1);
  expect(meshesNamed(snowman.object, 'snowpeak-snowman-arms').filter(shown)).toHaveLength(1);
  expect(top - ground).toBeGreaterThan(1.3);
  expect(top - ground).toBeLessThan(2);

  snowman.interact();
  expect(snowman.prompt(), 'busy while it falls').toBeNull();
  expect(snow(props).live.length, 'a puff of snow').toBeGreaterThan(0);
  run(1.5);
  expect(snowman.prompt()).toBe('滚个雪球');
  expect(balls(), 'back to the bare patch').toHaveLength(0);

  // Mashed for ten seconds: never more than three balls, and it keeps cycling.
  let most = 0;
  const seen = new Set<string | null>();
  for (let f = 0; f < 600; f++) {
    seen.add(snowman.prompt());
    snowman.interact();
    snowman.interact();
    run(DT);
    most = Math.max(most, balls().length);
  }
  expect(most).toBe(3);
  for (const p of ['滚个雪球', '再滚一个', '给雪人安个头', '推倒雪人']) expect(seen.has(p), p).toBe(true);
  props.dispose();
});

test('the ice axe is pulled out to lean on the hut wall and planted again', () => {
  const { props, run } = makeRig();
  const axe = item(props, '拔出冰镐');
  const planted = boxOf(axe.object);
  const at = planted.getCenter(new THREE.Vector3());
  expect(planted.min.y, 'its spike is in the snow').toBeLessThan(layout.heightAt(at.x, at.z) - 0.05);

  axe.interact();
  run(1.2);
  expect(axe.prompt()).toBe('插回冰镐');
  const leaning = boxOf(axe.object);
  const lc = leaning.getCenter(new THREE.Vector3());
  expect(HUT_FRONT_Z - leaning.max.z, 'against the wall').toBeLessThan(0.15);
  expect(leaning.max.z).toBeLessThan(HUT_FRONT_Z + 0.02);
  expect(Math.abs(lc.x - layout.returnDoor.position[0]), 'clear of the doorway').toBeGreaterThan(PORTAL.doorWidth / 2 + 0.15);
  expect(Math.abs(leaning.min.y - layout.heightAt(lc.x, lc.z)), 'standing on the deck').toBeLessThan(0.08);

  axe.interact();
  run(1.2);
  expect(axe.prompt()).toBe('拔出冰镐');
  const back = boxOf(axe.object);
  expect(back.min.distanceTo(planted.min)).toBeLessThan(1e-3);
  expect(back.max.distanceTo(planted.max)).toBeLessThan(1e-3);
  props.dispose();
});

test('the cairn stops growing at five stones', () => {
  const { props, run } = makeRig();
  const cairn = item(props, '往石堆上添一块石头');
  const stones = () => meshesNamed(cairn.object, 'snowpeak-cairn-stone').filter(shown);
  expect(stones()).toHaveLength(0);
  for (let k = 0; k < 8; k++) cairn.interact();
  run(1);
  expect(stones()).toHaveLength(5);
  expect(cairn.prompt()).toBeNull();
  // Stacked one on another, each above the last, over the cairn's base.
  const [cx, cz] = layout.cairnSpot;
  const boxes = stones().map(boxOf).sort((a, b) => a.min.y - b.min.y);
  const base = boxOf(cairn.object.getObjectByName('snowpeak-cairn-base')!);
  let below = base;
  for (const b of boxes) {
    const c = b.getCenter(new THREE.Vector3());
    expect(Math.hypot(c.x - cx, c.z - cz)).toBeLessThan(0.25);
    expect(c.y).toBeGreaterThan(below.max.y - 0.1);
    expect(b.min.y).toBeLessThan(below.max.y + 0.02);
    below = b;
  }
  props.dispose();
});

test('the sled slides down and is pulled back to the top', () => {
  const { props, run } = makeRig();
  const sled = item(props, '推一下雪橇');
  const pos = () => sled.object.getWorldPosition(new THREE.Vector3());
  const start = pos();
  const [fx, fz] = layout.sledRun.from;
  const [tx, tz] = layout.sledRun.to;
  expect(Math.hypot(start.x - fx, start.z - fz)).toBeLessThan(0.05);

  sled.interact();
  expect(sled.prompt(), 'busy while it slides').toBeNull();
  const track: THREE.Vector3[] = [];
  run(4.5, () => {
    const p = pos();
    track.push(p);
    // On the fixed line from the top to the bottom, riding on the snow.
    const ux = (tx - fx) / Math.hypot(tx - fx, tz - fz);
    const uz = (tz - fz) / Math.hypot(tx - fx, tz - fz);
    expect(Math.abs((p.x - fx) * uz - (p.z - fz) * ux)).toBeLessThan(0.05);
    expect(Math.abs(p.y - layout.heightAt(p.x, p.z))).toBeLessThan(0.1);
  });
  const end = pos();
  expect(Math.hypot(end.x - tx, end.z - tz), 'stopped at the bottom').toBeLessThan(0.05);
  const run8 = Math.hypot(end.x - start.x, end.z - start.z);
  expect(run8).toBeGreaterThan(7);
  expect(run8).toBeLessThan(10);
  // Fast at first, then slower until it stops: the first second covers far more than the next.
  const d = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
  const first = d(track[59], start);
  const second = d(track[119], track[59]);
  expect(first).toBeGreaterThan(1.3 * second);
  expect(d(track[track.length - 1], track[track.length - 2]), 'at rest').toBeLessThan(1e-4);
  expect(sled.prompt()).toBe('把雪橇拉回来');

  sled.interact();
  expect(sled.prompt(), 'busy while it is pulled').toBeNull();
  run(4.5);
  expect(pos().distanceTo(start)).toBeLessThan(1e-3);
  expect(sled.prompt()).toBe('推一下雪橇');
  props.dispose();
});

test('the lantern toggles without adding or hiding lights', () => {
  const { props, run } = makeRig();
  const scene = new THREE.Scene();
  scene.add(props.group);
  for (const l of props.lights) scene.add(l);
  const before = lightSnapshot(scene);
  expect(props.lights).toHaveLength(0);

  const lantern = item(props, '点亮提灯');
  const [glass] = meshesNamed(lantern.object, 'snowpeak-lantern-glass');
  const color = (glass.material as THREE.MeshBasicMaterial).color;
  expect(lum(color)).toBeLessThan(0.85);

  lantern.interact();
  run(0.3);
  expect(lightSnapshot(scene)).toEqual(before);
  expect(lantern.prompt()).toBe('熄灭提灯');
  expect(lum(color)).toBeGreaterThan(0.85);

  lantern.interact();
  run(0.3);
  expect(lightSnapshot(scene)).toEqual(before);
  expect(lantern.prompt()).toBe('点亮提灯');
  expect(lum(color)).toBeLessThan(0.85);
  props.dispose();
});

test('shaking the pine branch swings it and drops its snow', () => {
  const { props, run } = makeRig();
  const branch = item(props, '摇一摇松枝');
  const rest = branch.object.quaternion.clone();
  const at = centreOf(branch.object);
  branch.interact();
  const fresh = snow(props).live;
  expect(fresh).toHaveLength(30);
  for (const p of fresh) expect(p.distanceTo(at), 'snow starts on the branch').toBeLessThan(1.2);
  let swung = 0;
  run(1, () => {
    swung = Math.max(swung, branch.object.quaternion.angleTo(rest));
  });
  expect(swung).toBeGreaterThan(0.08);
  // Under gravity -3 and the air's drag the snow falls about a metre in the first second.
  expect(mean(snow(props).live).y, 'the snow falls').toBeLessThan(mean(fresh).y - 0.5);
  run(6);
  expect(branch.object.quaternion.angleTo(rest), 'the branch comes to rest').toBeLessThan(0.01);
  props.dispose();
});

test('every interactable is reachable: some standing point within reach sees it unoccluded', async () => {
  const scene = new SnowpeakScene();
  await scene.load(makeCtx());
  const [, , sz] = layout.summit;
  const [cx, cz] = layout.cairnSpot;
  const [fx, fz] = layout.sledRun.from;
  const zones: Zone[] = [
    { x0: -4, x1: 4, z0: sz - 4, z1: sz + 4, step: 0.4 },                     // round the bell frame
    { x0: -10, x1: 10, z0: 45, z1: HUT_FRONT_Z - 0.5, step: 0.4 },            // the deck and the snow before the hut
    { x0: -11, x1: -4.3, z0: 50, z1: 62, step: 0.4 },                          // west of the hut
    { x0: cx - 4, x1: cx + 4, z0: cz - 4, z1: cz + 4, step: 0.4 },             // round the cairn
    { x0: fx - 4, x1: fx + 4, z0: fz - 4, z1: fz + 4, step: 0.4 },             // the top of the sled run
  ];
  expectReachable(scene, zones, layout.heightAt);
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

test('the whole summit stays within budget after adding props', async () => {
  const scene = new SnowpeakScene();
  await scene.load(makeCtx());
  const { drawCalls, triangles, shadowLights } = sceneBudget(scene.scene);
  let points = 0;
  scene.scene.traverse((o) => {
    if ((o as THREE.Points).isPoints) points++;
  });
  expect(points, 'one Points for the drifting snow, one for the thrown-up snow, one for winter flakes (L6)').toBe(3);
  expect(shadowLights).toBe(1);
  expect(drawCalls + points).toBeLessThanOrEqual(SNOWPEAK.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(SNOWPEAK.maxTriangles);
  for (const prompt of PROMPTS) {
    expect(scene.interactables.some((it) => it.prompt() === prompt), prompt).toBe(true);
  }
  scene.dispose();
});
