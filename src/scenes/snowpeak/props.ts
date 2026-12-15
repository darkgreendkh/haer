import * as THREE from 'three';
import { SNOWPEAK } from '../../config';
import { mulberry32 } from '../../core/random';
import type { Interactable } from '../../interact/Interactable';
import { Swing, Toggle } from '../../interact/behaviours';
import { disposeObject3D } from '../../render/dispose';
import { PieceCollector, ownedMesh } from '../../render/meshUtil';
import { createPaintedMaterial } from '../../render/painted';
import type { Box } from '../interior/layout';
import type { RoomBuild } from '../RoomBuild';
import { ParticleBurst } from '../world/burst';
import type { SnowpeakLayout } from './layout';
import { WIND_DIR, type Wind } from './wind';

const COLORS = {
  bronze: 0xa77a3c,
  bronzeDark: 0x7d5a2c,
  timberDark: 0x4e3524,
  snowman: 0xbfbdb9,
  trampled: 0xa6a8ae,
  pebble: 0x34312f,
  twig: 0x5b4030,
  shaft: 0x8a6a46,
  grip: 0xa8443a,
  steel: 0x8d949c,
  steelDark: 0x5f666e,
  stoneBase: 0x666d79,
  iron: 0x3b3f46,
  bark: 0x5a4232,
  needle: 0x3e5a45,
  needleLight: 0x4a6a4f,
  snow: 0xb3b0ab,
  slat: 0xa0703f,
  runner: 0x9c3b30,
  rope: 0xcdb48a,
  log: 0x8a6243,
  logEnd: 0xc49a6a,
  crate: 0x8a6440,
  crateDark: 0x684a30,
  shovelBlade: 0x4f6d8a,
  post: 0x5a4030,
  board: 0xa36b3a,
  boardDark: 0x8d5a32,
};
const CAIRN_STONES = [0x7d8490, 0x6c7380, 0x8a8f99, 0x737a86, 0x80878f];

/** Snow thrown up by the bell and shaken off the pine: white, linear luminance about 0.81 (under the 0.85 threshold). */
const SNOW_WHITE = 0xe4e9ef;
const SNOW_BURST = { capacity: 160, size: 0.08, gravity: -3, life: 2.5, drag: 1.4 };
/** The snow is carried at this many m/s per unit of wind strength (1 calm, 3 in a gust), along WIND_DIR. */
const WIND_CARRY = 2.2;
/** A gust lifts the snow at up to this many m/s, so the bell's spray hangs in the air as it blows away. */
const UPDRAFT = 1.2;

/** The bell hangs from the underside of the summit frame's lower beam, this high above the summit ground. */
const BELL_HANG = 2.57;
const BELL_HZ = 0.9;
const BELL_DAMPING = 1.2;
/** One ring swings the bell about this far (rad); it ignores further rings while it swings that much. */
const BELL_KICK = 0.35;
const BELL_SNOW = 80;
/** Rings closer together than this throw up no more snow (the gust still restarts). */
const BELL_SNOW_EVERY = 0.5;

/** Snowman: three balls (radius, how far each sinks into the one below), each grown over GROW_TIME. */
const SNOWMAN_BALLS: Array<[number, number]> = [[0.42, 0.06], [0.3, 0.08], [0.21, 0.06]];
const GROW_TIME = 0.6;
const GROW_MIN = 0.08;
/** Knocked down: it tips over for FALL_TIP seconds and crumbles into snow until FALL_TIME. */
const FALL_TIP = 0.45;
const FALL_TIME = 1.0;
const SNOWMAN_PROMPTS = ['滚个雪球', '再滚一个', '给雪人安个头', '推倒雪人'];

/** Ice axe: pulled out it flies over to lean on the hut wall in AXE_TIME, arcing AXE_LIFT up. */
const AXE_TIME = 1.0;
const AXE_LIFT = 0.8;
const AXE_BURIED = 0.22;
const AXE_LEAN = 0.4;

const CAIRN_MAX = 5;
const STONE_DROP = 0.3;
const STONE_DROP_TIME = 0.2;

/** Unlit lantern glass: dim, well under the bloom threshold. Lit: warm, linear luminance about 1.0, above it. */
const LANTERN_OFF = new THREE.Color(0x4d4032);
const LANTERN_ON = new THREE.Color(0xffd08a).multiplyScalar(1.5);

const PINE_HZ = 1.4;
const PINE_DAMPING = 2.2;
const PINE_KICK = 0.2;
const PINE_SNOW = 30;
/** Seconds the shaken branch takes to gather its snow again. */
const PINE_REGROW = 6;

/** Sled: slides down the run in SLIDE_TIME, slowing steadily from the push; pulled back up in PULL_TIME. */
const SLIDE_TIME = 3.4;
const PULL_TIME = 3.0;

const ICO = new THREE.IcosahedronGeometry(1, 0);
const ico = (r: number): THREE.BufferGeometry => ICO.clone().scale(r, r, r);

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** One prop: its scene object, interactables, colliders and per-frame update. */
interface Part {
  object: THREE.Object3D;
  interactables: Interactable[];
  colliders?: Box[];
  update?(dt: number, elapsed: number): void;
}

/** A cylinder piece from a to b (radius r0 at a, r1 at b). */
function stick(c: PieceCollector, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, color: number, segs = 6): void {
  const d = b.clone().sub(a);
  const len = d.length();
  const geo = new THREE.CylinderGeometry(r1, r0, len, segs);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
  const m = a.clone().add(b).multiplyScalar(0.5);
  c.add(geo, color, m.x, m.y, m.z, e.y, e.x, e.z);
}

/** Shows or hides `o`; hidden, it is also taken off layer 0 so the interaction ray cannot pick it. */
function setShown(o: THREE.Object3D, on: boolean): void {
  o.visible = on;
  o.traverse((c) => (on ? c.layers.enable(0) : c.layers.disable(0)));
}

/**
 * A pendulum kicked by a press: a press kicks it by `kick` rad unless it still swings that much (or was kicked this
 * frame), so mashing never winds it up.
 */
function kickable(hz: number, damping: number, kick: number): { swing: Swing; kick(): void; update(dt: number): void } {
  const swing = new Swing(hz, damping);
  const omega = 2 * Math.PI * hz;
  let prev = 0;
  let speed = 0;
  let kicked = false;
  return {
    swing,
    kick() {
      if (kicked || Math.hypot(swing.angle, speed / omega) >= kick) return;
      swing.kick(kick * omega);
      kicked = true;
    },
    update(dt) {
      swing.update(dt);
      speed = dt > 0 ? (swing.angle - prev) / dt : 0;
      prev = swing.angle;
      kicked = false;
    },
  };
}

/**
 * The snowy summit's interactables (seven, besides the return door): the bell in the summit frame (a gust and a
 * spray of snow blown off to one side), a snowman built in three presses and knocked down by the fourth, an ice axe
 * planted in the snow before the hut door, a cairn that takes five stones, a lantern on a hook by the hut window
 * (material colour only, no light), a snowy branch on a little pine beside the hut and a sled at the top of its run.
 * Both kinds of snow share one ParticleBurst. Only the cairn and the pine have colliders. The clutter that does
 * nothing is buildSnowpeakClutter.
 */
export function createSnowpeakProps(layout: SnowpeakLayout, wind: Wind): RoomBuild {
  const group = new THREE.Group();
  group.name = 'snowpeak-props';
  const snow = new ParticleBurst({ ...SNOW_BURST, color: SNOW_WHITE, seed: SNOWPEAK.seed + 71 });
  snow.points.name = 'snowpeak-snow';
  group.add(snow.points);

  const parts: Part[] = [
    buildBell(layout, wind, snow),
    buildSnowman(layout, snow),
    buildIceAxe(layout),
    buildCairn(layout),
    buildLantern(layout),
    buildPine(layout, snow),
    buildSled(layout),
  ];
  const interactables: Interactable[] = [];
  const colliders: Box[] = [];
  const updaters: Array<(dt: number, elapsed: number) => void> = [
    (dt) => {
      const s = wind.strength.value;
      snow.wind.set(WIND_DIR.x * WIND_CARRY * s, (UPDRAFT * (s - 1)) / 2, WIND_DIR.z * WIND_CARRY * s);
      snow.update(dt);
    },
  ];
  for (const p of parts) {
    group.add(p.object);
    interactables.push(...p.interactables);
    if (p.colliders) colliders.push(...p.colliders);
    if (p.update) updaters.push(p.update);
  }

  return {
    group,
    interactables,
    lights: [],
    colliders,
    update(dt: number, elapsed: number) {
      for (let i = 0; i < updaters.length; i++) updaters[i](dt, elapsed);
    },
    dispose() {
      disposeObject3D(group);
    },
  };
}

// ==========================================================================
// The summit bell: rung, it swings, the wind gusts and the snow on the ridge is thrown up and blown away
// ==========================================================================
function buildBell(layout: SnowpeakLayout, wind: Wind, snow: ParticleBurst): Part {
  const [sx, sy, sz] = layout.summit;
  const pivot = new THREE.Group();
  pivot.name = 'snowpeak-bell';
  pivot.position.set(sx, sy + BELL_HANG, sz);

  const v2 = (r: number, y: number) => new THREE.Vector2(r, y);
  const profile = [
    v2(0, -0.12), v2(0.09, -0.13), v2(0.15, -0.17), v2(0.17, -0.26), v2(0.19, -0.4), v2(0.23, -0.53), v2(0.28, -0.6), v2(0.285, -0.62),
  ];
  const bell = new PieceCollector()
    .box(0.18, 0.08, 0.12, COLORS.timberDark, 0, -0.04, 0)
    .add(new THREE.TorusGeometry(0.04, 0.014, 5, 10), COLORS.bronzeDark, 0, -0.1, 0)
    .add(new THREE.LatheGeometry(profile, 16), COLORS.bronze)
    .add(new THREE.TorusGeometry(0.275, 0.02, 5, 20), COLORS.bronzeDark, 0, -0.605, 0, 0, Math.PI / 2)
    .cyl(0.01, 0.01, 0.36, COLORS.iron, 0, -0.33, 0, 5)
    .sphere(0.05, COLORS.iron, 0, -0.53, 0, 8)
    .build('snowpeak-bell-body', 0x3b2a18, false);
  // Open at the mouth: both faces lit, so the inside shows from below.
  (bell.material as THREE.Material).side = THREE.DoubleSide;
  pivot.add(bell);

  const swing = kickable(BELL_HZ, BELL_DAMPING, BELL_KICK);
  // The spray rises from the snow a little upwind of the frame, so it blows through it.
  const sprayAt = new THREE.Vector3(sx - WIND_DIR.x * 0.8, sy + 1.3, sz - WIND_DIR.z * 0.8);
  let sinceSnow = Infinity;
  return {
    object: pivot,
    interactables: [{
      object: pivot,
      prompt: () => '敲响山顶的铃',
      interact: () => {
        wind.gust(SNOWPEAK.gustTime);
        if (sinceSnow >= BELL_SNOW_EVERY) {
          snow.emit(sprayAt, BELL_SNOW, 3, 1.5);
          sinceSnow = 0;
        }
        swing.kick();
      },
    }],
    update(dt) {
      sinceSnow += dt;
      swing.update(dt);
      pivot.rotation.x = swing.swing.angle;
    },
  };
}

// ==========================================================================
// Snowman on the snow west of the deck: base, body, then a head with stone eyes and stick arms; then knocked down
// ==========================================================================
function buildSnowman(layout: SnowpeakLayout, snow: ParticleBurst): Part {
  const [hx] = layout.hut.center;
  const deckFront = layout.hut.deck.min.z;
  const x = hx - 6.8;
  const z = deckFront - 1.4;
  const gy = layout.heightAt(x, z);
  const root = new THREE.Group();
  root.name = 'snowpeak-snowman';
  root.position.set(x, gy, z);
  // Facing the deck (local +Z).
  root.rotation.y = Math.atan2(hx - x, (layout.hut.deck.min.z + layout.hut.deck.max.z) / 2 - z);

  // The bare patch of rolled, trampled snow: always there, so there is something to aim at.
  const patch = ownedMesh(new THREE.SphereGeometry(1, 14, 5).scale(0.85, 0.07, 0.85), COLORS.trampled, 'snowpeak-snowman-patch', undefined, false);
  root.add(patch);

  // The stack tips over about its foot; each ball grows from the point where it rests on the one below.
  const stack = new THREE.Group();
  root.add(stack);
  const growers: THREE.Group[] = [];
  let contact = 0;
  // One unit sphere (and one outline shell, the slow part to build) scaled to each ball; each ball owns its material.
  const unit = ownedMesh(new THREE.SphereGeometry(1, 16, 12), COLORS.snowman, 'snowpeak-snowman-ball-0', 0x8a8f9a);
  const shell = unit.getObjectByName('outline')!;
  SNOWMAN_BALLS.forEach(([r, sink], k) => {
    const g = new THREE.Group();
    g.position.y = contact - (k === 0 ? sink : 0);
    let ball = unit;
    if (k > 0) {
      ball = new THREE.Mesh(unit.geometry, createPaintedMaterial({ color: COLORS.snowman }));
      ball.name = `snowpeak-snowman-ball-${k}`;
      ball.castShadow = true;
      ball.receiveShadow = true;
      ball.add(shell.clone());
    }
    ball.scale.setScalar(r);
    ball.position.y = r - (k === 0 ? 0 : sink);
    g.add(ball);
    contact = g.position.y + ball.position.y + r;
    growers.push(g);
    stack.add(g);
  });
  // Stone eyes on the head, facing local +Z.
  const [hr] = SNOWMAN_BALLS[2];
  const head = growers[2].children[0] as THREE.Mesh;
  const eyes = new PieceCollector()
    .sphere(0.028, COLORS.pebble, -0.07, 0.05, hr * 0.93, 6)
    .sphere(0.028, COLORS.pebble, 0.07, 0.05, hr * 0.93, 6)
    .build('snowpeak-snowman-eyes', undefined, false);
  eyes.position.copy(head.position);
  growers[2].add(eyes);
  // Stick arms out of the body, growing with the head.
  const body = growers[1];
  const arms = new THREE.Group();
  arms.position.set(0, body.position.y + (body.children[0] as THREE.Mesh).position.y + 0.05, 0);
  const twigs = new PieceCollector();
  const v = (ax: number, ay: number, az: number) => new THREE.Vector3(ax, ay, az);
  for (const s of [-1, 1]) {
    stick(twigs, v(s * 0.22, 0, 0), v(s * 0.62, 0.22, 0.04), 0.018, 0.011, COLORS.twig, 5);
    stick(twigs, v(s * 0.5, 0.15, 0.03), v(s * 0.6, 0.34, 0.06), 0.009, 0.006, COLORS.twig, 4);
    stick(twigs, v(s * 0.55, 0.19, 0.04), v(s * 0.72, 0.2, -0.02), 0.008, 0.005, COLORS.twig, 4);
  }
  arms.add(twigs.build('snowpeak-snowman-arms', 0x2e2018, false));
  stack.add(arms);

  const hideAll = () => {
    for (const g of growers) {
      setShown(g, false);
      g.scale.setScalar(GROW_MIN);
    }
    setShown(arms, false);
    arms.scale.setScalar(GROW_MIN);
    stack.rotation.x = 0;
    stack.scale.setScalar(1);
  };
  hideAll();

  root.updateMatrixWorld(true);
  const midAt = root.localToWorld(new THREE.Vector3(0, 0.8, 0));
  const landAt = root.localToWorld(new THREE.Vector3(0, 0.3, -0.9));

  let stage = 0;
  let anim: 'idle' | 'grow' | 'fall' = 'idle';
  let t = 0;
  let landed = false;
  return {
    object: root,
    interactables: [{
      object: root,
      prompt: () => (anim === 'idle' ? SNOWMAN_PROMPTS[stage] : null),
      interact: () => {
        if (anim !== 'idle') return;
        t = 0;
        if (stage < SNOWMAN_BALLS.length) {
          anim = 'grow';
          setShown(growers[stage], true);
          if (stage === 2) setShown(arms, true);
        } else {
          anim = 'fall';
          landed = false;
          snow.emit(midAt, 25, 1.4, 0.45);
        }
      },
    }],
    update(dt) {
      if (anim === 'idle') return;
      t += dt;
      if (anim === 'grow') {
        const s = t >= GROW_TIME ? 1 : GROW_MIN + (1 - GROW_MIN) * smooth(t / GROW_TIME);
        growers[stage].scale.setScalar(s);
        if (stage === 2) arms.scale.setScalar(s);
        if (t >= GROW_TIME) {
          stage++;
          anim = 'idle';
        }
        return;
      }
      // Tipping over backwards, faster and faster, then crumbling into the snow.
      const tip = Math.min(1, t / FALL_TIP);
      stack.rotation.x = (-Math.PI / 2) * tip * tip;
      if (t >= FALL_TIP && !landed) {
        landed = true;
        snow.emit(landAt, 40, 1.6, 0.7);
      }
      stack.scale.setScalar(1 - (1 - GROW_MIN) * smooth((t - FALL_TIP) / (FALL_TIME - FALL_TIP)));
      if (t >= FALL_TIME) {
        hideAll();
        stage = 0;
        anim = 'idle';
      }
    },
  };
}

// ==========================================================================
// Ice axe planted in the snow before the deck: pulled out, it leans on the hut wall beside the door; and back
// ==========================================================================
function buildIceAxe(layout: SnowpeakLayout): Part {
  const doorX = layout.returnDoor.position[0];
  const front = layout.hut.center[2] - layout.hut.size[2] / 2;
  const pivot = new THREE.Group();
  pivot.name = 'snowpeak-ice-axe';
  // Local +Y from the spike's tip up the shaft; the pick points along local +X.
  const axe = new PieceCollector()
    .add(new THREE.ConeGeometry(0.02, 0.1, 6).rotateX(Math.PI), COLORS.steel, 0, 0.05, 0)
    .cyl(0.017, 0.019, 0.66, COLORS.shaft, 0, 0.42, 0, 7)
    .cyl(0.021, 0.021, 0.2, COLORS.grip, 0, 0.24, 0, 7)
    .box(0.06, 0.07, 0.035, COLORS.steelDark, 0, 0.75, 0)
    .box(0.26, 0.03, 0.022, COLORS.steel, 0.15, 0.755, 0, 0, 0, -0.18)
    .box(0.1, 0.025, 0.05, COLORS.steel, -0.08, 0.765, 0, 0, 0, 0.1)
    .build('snowpeak-ice-axe-body', 0x2a2622, false);
  pivot.add(axe);

  // Planted: in the snow a step before the deck, west of the door path, leaning a touch.
  const px = doorX - 1.5;
  const pz = layout.hut.deck.min.z - 0.7;
  const plantedPos = new THREE.Vector3(px, layout.heightAt(px, pz) - AXE_BURIED, pz);
  const plantedRot = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.06, 0.5, 0.08, 'YXZ'));
  // Leaning: on the deck against the wall west of the door, top resting on the stone, pick along the wall.
  const lx = doorX - 1.25;
  const lz = front - 0.33;
  const leanPos = new THREE.Vector3(lx, layout.heightAt(lx, lz), lz);
  const leanRot = new THREE.Quaternion().setFromEuler(new THREE.Euler(AXE_LEAN, 0, 0, 'YXZ'));
  pivot.position.copy(plantedPos);
  pivot.quaternion.copy(plantedRot);

  const toggle = new Toggle(AXE_TIME, false);
  return {
    object: pivot,
    interactables: [{
      object: pivot,
      prompt: () => (toggle.open ? '插回冰镐' : '拔出冰镐'),
      interact: () => toggle.toggle(),
    }],
    update(dt) {
      if (!toggle.moving) return;
      toggle.update(dt);
      const k = toggle.t;
      pivot.position.lerpVectors(plantedPos, leanPos, k);
      pivot.position.y += AXE_LIFT * Math.sin(Math.PI * k);
      pivot.quaternion.slerpQuaternions(plantedRot, leanRot, k);
    },
  };
}

// ==========================================================================
// Cairn beside the mid-ridge trail: five stones, one per press, each dropped onto the last
// ==========================================================================
function buildCairn(layout: SnowpeakLayout): Part {
  const [cx, cz] = layout.cairnSpot;
  const gy = layout.heightAt(cx, cz);
  const rng = mulberry32(SNOWPEAK.seed + 29);
  const cairn = new THREE.Group();
  cairn.name = 'snowpeak-cairn';
  cairn.position.set(cx, gy, cz);

  const baseGeo = ico(1).scale(0.42, 0.3, 0.4).rotateY(rng() * Math.PI);
  baseGeo.computeBoundingBox();
  const base = ownedMesh(baseGeo, COLORS.stoneBase, 'snowpeak-cairn-base', 0x3c424c);
  base.position.y = 0.04;
  cairn.add(base);

  const stones: THREE.Mesh[] = [];
  const rests: number[] = [];
  let top = base.position.y + baseGeo.boundingBox!.max.y;
  const radii = [0.3, 0.25, 0.21, 0.17, 0.13];
  radii.forEach((r, k) => {
    const geo = ico(1).scale(r, r * 0.45, r * (0.85 + 0.15 * rng())).rotateY(rng() * Math.PI);
    geo.computeBoundingBox();
    const stone = ownedMesh(geo, CAIRN_STONES[k], `snowpeak-cairn-stone-${k}`, 0x3c424c);
    const rest = top - geo.boundingBox!.min.y - 0.02;
    stone.position.set((rng() - 0.5) * 0.05, rest, (rng() - 0.5) * 0.05);
    top = rest + geo.boundingBox!.max.y;
    setShown(stone, false);
    cairn.add(stone);
    stones.push(stone);
    rests.push(rest);
  });

  const ages = stones.map(() => Infinity);
  let placed = 0;
  return {
    object: cairn,
    interactables: [{
      object: cairn,
      prompt: () => (placed >= CAIRN_MAX ? null : '往石堆上添一块石头'),
      interact: () => {
        if (placed >= CAIRN_MAX) return;
        setShown(stones[placed], true);
        ages[placed] = 0;
        placed++;
      },
    }],
    colliders: [{ center: [cx, gy + 0.35, cz], size: [0.6, 0.7, 0.6] }],
    update(dt) {
      for (let k = 0; k < placed; k++) {
        if (ages[k] >= STONE_DROP_TIME) continue;
        ages[k] += dt;
        const u = Math.min(1, ages[k] / STONE_DROP_TIME);
        stones[k].position.y = rests[k] + STONE_DROP * (1 - u * u);
      }
    },
  };
}

// ==========================================================================
// Lantern on an iron hook beside the hut's east front window: lit and unlit by colour only
// ==========================================================================
function buildLantern(layout: SnowpeakLayout): Part {
  const front = layout.hut.center[2] - layout.hut.size[2] / 2;
  const lantern = new THREE.Group();
  lantern.name = 'snowpeak-lantern';
  lantern.position.set(layout.hut.center[0] + 3.1, 0, front);

  const hookY = 2.2;
  const out = 0.34;
  lantern.add(new PieceCollector()
    .box(0.08, 0.2, 0.02, COLORS.iron, 0, hookY - 0.04, -0.01)
    .box(0.025, 0.025, out + 0.02, COLORS.iron, 0, hookY, -out / 2 - 0.01)
    .box(0.02, 0.06, 0.02, COLORS.iron, 0, hookY - 0.03, -out)
    .build('snowpeak-lantern-hook', 0x22252a, false));

  const body = new THREE.Group();
  body.position.set(0, hookY - 0.06, -out);
  const frame = new PieceCollector()
    .add(new THREE.TorusGeometry(0.035, 0.007, 4, 10), COLORS.iron, 0, -0.02, 0)
    .add(new THREE.ConeGeometry(0.12, 0.08, 4), COLORS.iron, 0, -0.09, 0, Math.PI / 4)
    .box(0.17, 0.02, 0.17, COLORS.iron, 0, -0.14, 0)
    .box(0.18, 0.025, 0.18, COLORS.iron, 0, -0.37, 0);
  for (const [fx, fz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    frame.box(0.016, 0.22, 0.016, COLORS.iron, fx * 0.075, -0.255, fz * 0.075);
  }
  body.add(frame.build('snowpeak-lantern-frame', 0x22252a, false));
  const glassMat = new THREE.MeshBasicMaterial({ color: LANTERN_OFF.clone() });
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.2, 0.13), glassMat);
  glass.name = 'snowpeak-lantern-glass';
  glass.position.y = -0.255;
  glass.castShadow = false;
  glass.receiveShadow = false;
  body.add(glass);
  lantern.add(body);

  const sway = kickable(1.1, 1.6, 0.12);
  let lit = false;
  return {
    object: lantern,
    interactables: [{
      object: lantern,
      prompt: () => (lit ? '熄灭提灯' : '点亮提灯'),
      interact: () => {
        lit = !lit;
        glassMat.color.copy(lit ? LANTERN_ON : LANTERN_OFF);
        sway.kick();
      },
    }],
    update(dt) {
      sway.update(dt);
      // Swings along the wall, never into it.
      body.rotation.z = sway.swing.angle;
    },
  };
}

// ==========================================================================
// A little snowy pine west of the hut: its low branch shaken, it swings and drops its snow
// ==========================================================================
function buildPine(layout: SnowpeakLayout, snow: ParticleBurst): Part {
  const [hx, , hz] = layout.hut.center;
  const tx = hx - 7.0;
  const tz = hz - 1.0;
  const gy = layout.heightAt(tx, tz);
  const object = new THREE.Group();
  object.name = 'snowpeak-pine';
  object.position.set(tx, gy, tz);

  const tree = new PieceCollector().cyl(0.1, 0.16, 2.9, COLORS.bark, 0, 1.4, 0, 7);
  const tiers: Array<[number, number, number]> = [[0.35, 1.15, 1.2], [1.05, 0.92, 1.1], [1.7, 0.68, 0.95], [2.3, 0.44, 0.85]];
  tiers.forEach(([y0, r, h], k) => {
    tree.add(new THREE.ConeGeometry(r, h, 9), k % 2 ? COLORS.needleLight : COLORS.needle, 0, y0 + h / 2, 0, k * 0.4);
    tree.add(new THREE.ConeGeometry(r * 0.72, h * 0.5, 9), COLORS.snow, 0, y0 + h * 0.62, 0, k * 0.4 + 0.2);
  });
  object.add(tree.build('snowpeak-pine-tree', 0x26352b));

  // The branch reaches out toward the deck (local +X) under the second tier.
  const toward = new THREE.Vector2(hx - 2 - tx, layout.hut.deck.min.z - tz).normalize();
  const base = new THREE.Group();
  base.position.y = 1.25;
  base.rotation.y = Math.atan2(-toward.y, toward.x);
  const pivot = new THREE.Group();
  pivot.name = 'snowpeak-pine-branch';
  base.add(pivot);
  object.add(base);
  const wood = new PieceCollector();
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  stick(wood, v(0.1, 0, 0), v(0.9, 0.06, 0.02), 0.045, 0.032, COLORS.bark);
  stick(wood, v(0.9, 0.06, 0.02), v(1.65, 0.04, -0.03), 0.032, 0.015, COLORS.bark);
  stick(wood, v(0.8, 0.05, 0.02), v(1.25, 0.06, 0.35), 0.015, 0.008, COLORS.bark, 5);
  stick(wood, v(1.1, 0.05, 0), v(1.45, 0.07, -0.32), 0.013, 0.007, COLORS.bark, 5);
  // Flat fans of needles splaying out along the twigs (x, y, z, size, turn off the branch's line).
  const tufts: Array<[number, number, number, number, number]> = [
    [0.7, 0.03, 0.03, 0.2, 0.5], [0.75, 0.03, -0.02, 0.2, -0.6], [1.0, 0.06, 0.12, 0.17, 0.9], [1.05, 0.06, -0.08, 0.18, -0.4],
    [1.2, 0.06, 0.32, 0.15, 0.3], [1.4, 0.07, -0.3, 0.14, -0.3], [1.3, 0.05, 0.0, 0.2, 0.15], [1.6, 0.04, -0.03, 0.16, 0],
  ];
  const fan = (s: number) => new THREE.ConeGeometry(s, s * 2.4, 6).scale(0.4, 1, 1).rotateZ(-Math.PI / 2).translate(s * 1.1, 0, 0);
  tufts.forEach(([x, y, z, s, turn], k) => wood.add(fan(s), k % 2 ? COLORS.needle : COLORS.needleLight, x, y, z, turn));
  pivot.add(wood.build('snowpeak-pine-branch-wood', undefined, false));
  // Snow lying along the top of each fan.
  const clumps = new PieceCollector();
  tufts.forEach(([x, y, z, s, turn]) => clumps.add(fan(s * 0.7).scale(1, 0.7, 1), COLORS.snow, x, y + s * 0.12, z, turn));
  const snowCap = clumps.build('snowpeak-pine-branch-snow', undefined, false);
  pivot.add(snowCap);

  object.updateMatrixWorld(true);
  const shedAt = pivot.localToWorld(new THREE.Vector3(1.15, 0.12, 0));
  const swing = kickable(PINE_HZ, PINE_DAMPING, PINE_KICK);
  let snowAmount = 1;
  return {
    object,
    interactables: [{
      object: pivot,
      prompt: () => '摇一摇松枝',
      interact: () => {
        snow.emit(shedAt, PINE_SNOW, 0.6, 0.35);
        snowAmount = 0;
        swing.kick();
      },
    }],
    colliders: [{ center: [tx, gy + 1.0, tz], size: [0.9, 2.0, 0.9] }],
    update(dt) {
      swing.update(dt);
      pivot.rotation.set(0, 0.3 * swing.swing.angle, swing.swing.angle);
      if (snowAmount < 1) {
        snowAmount = Math.min(1, snowAmount + dt / PINE_REGROW);
        snowCap.scale.y = 0.1 + 0.9 * snowAmount;
      }
    },
  };
}

// ==========================================================================
// Sled at the top of the run beside the hut: pushed, it slides about 8 m down and stops; pulled back up again
// ==========================================================================
function buildSled(layout: SnowpeakLayout): Part {
  const [fx, fz] = layout.sledRun.from;
  const [tx, tz] = layout.sledRun.to;
  const len = Math.hypot(tx - fx, tz - fz);
  const ux = (tx - fx) / len;
  const uz = (tz - fz) / len;
  const yaw = Math.atan2(ux, uz);
  const sled = new THREE.Group();
  sled.name = 'snowpeak-sled';
  sled.rotation.order = 'YXZ';

  // Origin under the middle of the runners; the nose is local +Z.
  const c = new PieceCollector();
  for (const s of [-1, 1]) {
    c.box(0.04, 0.04, 1.0, COLORS.runner, s * 0.22, 0.02, -0.05);
    c.box(0.04, 0.04, 0.26, COLORS.runner, s * 0.22, 0.1, 0.52, 0, -0.75);
    for (const z of [-0.4, 0.05, 0.4]) c.box(0.035, 0.13, 0.035, COLORS.runner, s * 0.22, 0.1, z);
  }
  for (const z of [-0.42, -0.16, 0.1, 0.36]) c.box(0.52, 0.03, 0.17, COLORS.slat, 0, 0.18, z);
  c.cyl(0.02, 0.02, 0.48, COLORS.slat, 0, 0.19, 0.62, 6, 0, Math.PI / 2);
  stick(c, new THREE.Vector3(0, 0.19, 0.63), new THREE.Vector3(0.05, 0.02, 0.9), 0.01, 0.01, COLORS.rope, 4);
  c.add(new THREE.TorusGeometry(0.16, 0.012, 4, 14), COLORS.rope, 0.08, 0.015, 1.04, 0, Math.PI / 2);
  sled.add(c.build('snowpeak-sled-body', 0x3b2418, false));

  const place = (s: number) => {
    const x = fx + ux * len * s;
    const z = fz + uz * len * s;
    const h = (ax: number, az: number) => layout.heightAt(x + ax, z + az);
    sled.position.set(x, h(0, 0), z);
    sled.rotation.set(
      Math.atan2(h(-ux * 0.5, -uz * 0.5) - h(ux * 0.5, uz * 0.5), 1.0),
      yaw,
      // Local +X (right of the nose) is (uz, -ux) in plan: roll it up where the snow is higher.
      Math.atan2(h(uz * 0.25, -ux * 0.25) - h(-uz * 0.25, ux * 0.25), 0.5),
    );
  };
  place(0);

  /** Sliding down or resting at the bottom (false: pulled up or resting at the top). */
  let down = false;
  let t = Infinity;
  const duration = () => (down ? SLIDE_TIME : PULL_TIME);
  return {
    object: sled,
    interactables: [{
      object: sled,
      prompt: () => (t < duration() ? null : down ? '把雪橇拉回来' : '推一下雪橇'),
      interact: () => {
        if (t < duration()) return;
        down = !down;
        t = 0;
      },
    }],
    update(dt) {
      if (t >= duration()) return;
      t += dt;
      const u = Math.min(1, t / duration());
      // Down: the push's speed bleeds away steadily (fast, then slower until it stops). Up: pulled smoothly.
      place(down ? 1 - (1 - u) * (1 - u) : 1 - smooth(u));
    },
  };
}

// ==========================================================================
// Clutter that does nothing
// ==========================================================================

/**
 * A woodpile against the hut's west wall, a snow shovel leaning on its east wall, a wooden crate on the snow by the
 * deck, a signpost with two blank boards where the trail leaves the hut, and loose stones round the cairn. The
 * woodpile, the crate and the signpost have colliders.
 */
export function buildSnowpeakClutter(layout: SnowpeakLayout): { mesh: THREE.Mesh; colliders: Box[] } {
  const c = new PieceCollector();
  const colliders: Box[] = [];
  const [hx, , hz] = layout.hut.center;
  const halfW = layout.hut.size[0] / 2;
  const rng = mulberry32(SNOWPEAK.seed + 37);

  // Woodpile: three rows of logs lying across, end grain to the west, a little snow on top.
  const wx = hx - halfW - 0.3;
  const wz = hz + 0.6;
  const wy = layout.heightAt(wx, wz);
  for (let row = 0; row < 4; row++) {
    const n = 9 - row;
    for (let i = 0; i < n; i++) {
      const z = wz + (i - (n - 1) / 2) * 0.24;
      const y = wy + 0.12 + row * 0.21;
      c.cyl(0.11, 0.11, 0.5, COLORS.log, wx, y, z, 7, 0, Math.PI / 2);
      c.cyl(0.085, 0.085, 0.505, COLORS.logEnd, wx, y, z, 7, 0, Math.PI / 2);
    }
  }
  c.box(0.52, 0.08, 1.4, COLORS.snow, wx, wy + 0.92, wz);
  colliders.push({ center: [wx, wy + 0.5, wz], size: [0.56, 1.0, 2.3] });

  // Snow shovel leaning on the east wall.
  const sx = hx + halfW + 0.42;
  const sz = hz + 1.2;
  const sy = layout.heightAt(sx, sz);
  stick(c, new THREE.Vector3(sx, sy + 0.32, sz), new THREE.Vector3(hx + halfW + 0.05, sy + 1.35, sz), 0.018, 0.018, COLORS.shaft);
  c.box(0.03, 0.03, 0.18, COLORS.shaft, hx + halfW + 0.05, sy + 1.36, sz);
  c.box(0.04, 0.38, 0.3, COLORS.shovelBlade, sx + 0.06, sy + 0.17, sz, 0, 0, 0.35);

  // A wooden crate on the snow by the deck's west edge.
  const deck = layout.hut.deck;
  const cx = deck.min.x - 0.95;
  const cz = deck.max.z - 1.4;
  const cy = layout.heightAt(cx, cz);
  const crateYaw = 0.35;
  c.box(0.62, 0.55, 0.62, COLORS.crate, cx, cy + 0.27, cz, crateYaw);
  c.box(0.64, 0.07, 0.64, COLORS.crateDark, cx, cy + 0.1, cz, crateYaw);
  c.box(0.64, 0.07, 0.64, COLORS.crateDark, cx, cy + 0.45, cz, crateYaw);
  c.box(0.56, 0.06, 0.56, COLORS.snow, cx, cy + 0.58, cz, crateYaw);
  colliders.push({ center: [cx, cy + 0.3, cz], size: [0.62, 0.6, 0.62], rotY: crateYaw });

  // Signpost where the trail leaves the hut: one blank board toward the summit, one toward the sled run.
  const px = hx - 1.9;
  const pz = deck.min.z - 6.1;
  const py = layout.heightAt(px, pz);
  c.cyl(0.055, 0.065, 2.05, COLORS.post, px, py + 1.0, pz, 7);
  c.cyl(0.07, 0.06, 0.06, COLORS.snow, px, py + 2.05, pz, 7);
  const board = (dx: number, dz: number, y: number, color: number) => {
    const rot = Math.atan2(-dz, dx);
    c.add(new THREE.BoxGeometry(0.56, 0.13, 0.03).translate(0.3, 0, 0), color, px, py + y, pz, rot);
    c.add(new THREE.ConeGeometry(0.09, 0.1, 3).rotateZ(-Math.PI / 2).scale(1, 1, 0.33).translate(0.63, 0, 0), color, px, py + y, pz, rot);
  };
  board(0, -1, 1.78, COLORS.board);
  const [sfx, sfz] = layout.sledRun.from;
  board(sfx - px, sfz - pz, 1.5, COLORS.boardDark);
  colliders.push({ center: [px, py + 1.0, pz], size: [0.16, 2.0, 0.16] });

  // Loose stones round the cairn, waiting to be added.
  const [kx, kz] = layout.cairnSpot;
  for (let i = 0; i < 5; i++) {
    const a = 0.9 + i * 0.55 + rng() * 0.3;
    const r = 0.62 + rng() * 0.25;
    const x = kx + Math.cos(a) * r;
    const z = kz + Math.sin(a) * r;
    const s = 0.08 + rng() * 0.06;
    c.add(ico(1).scale(s, s * 0.5, s * 0.9), CAIRN_STONES[i], x, layout.heightAt(x, z) + s * 0.2, z, rng() * Math.PI);
  }

  return { mesh: c.build('snowpeak-clutter', 0x2b2520), colliders };
}
