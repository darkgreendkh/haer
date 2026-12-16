import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PORTAL, RAINGARDEN } from '../../config';
import { loadWorldMemory, patchWorldMemory } from '../../core/settings';
import { windUniforms } from '../../core/WindField';
import type { Interactable } from '../../interact/Interactable';
import { Pulse, Spinner, Toggle } from '../../interact/behaviours';
import { buildWoodenBench, createSeat, type SeatSpec } from '../../player/Seat';
import { disposeObject3D } from '../../render/dispose';
import { PieceCollector } from '../../render/meshUtil';
import { addOutline } from '../../render/outline';
import { createPaintedMaterial } from '../../render/painted';
import type { Box } from '../interior/layout';
import type { RoomBuild } from '../RoomBuild';
import { ParticleBurst } from '../world/burst';
import { type PropPart, cappedSwing, ico, smooth, stick } from '../world/propKit';
import type { RippleRings } from '../world/ripples';
import { ARCH_LEG, ARCH_RISE } from './garden';
import type { RaingardenLayout } from './layout';

const COLORS = {
  iron: 0x3d4c46,
  ironDark: 0x2a3531,
  wood: 0x6e5440,
  woodDark: 0x4f3b2c,
  woodLight: 0x9a7a58,
  stem: 0x55603a,
  leaf: 0x46703f,
  leafLight: 0x588548,
  leafDark: 0x355a35,
  blossomPink: 0xe3a0b4,
  blossomWhite: 0xeee8e0,
  rose: 0xc9506a,
  roseLight: 0xe58ea2,
  pad: 0x4f7a43,
  padDark: 0x3d6236,
  lily: 0xf3eee6,
  lilyHeart: 0xe8c860,
  bead: 0xbcd3df,
  house: 0x7f9aa6,
  houseRoof: 0x8a4f3c,
  hole: 0x231d18,
  bird: 0x7a5a40,
  birdChest: 0xd9a070,
  beak: 0xd99a3a,
  eye: 0x1a1612,
  plate: 0xd6d0c2,
  brass: 0xb08d4a,
  bladeRed: 0xd9675a,
  bladeYellow: 0xe6c35c,
  bladeBlue: 0x6b93c4,
  bladeWhite: 0xefe9dc,
  boots: 0xc9a443,
  bootsDark: 0x9a7c30,
  umbrella: 0x8f3f42,
  can: 0x6f8a7a,
  barrow: 0x5d7a8a,
  wheel: 0x2f2b28,
  pot: 0xa8664a,
  potDark: 0x8a4f36,
};
/** Pale green-tinted glass, as the greenhouse's. */
const GLASS_COLOR = 0xd5e7e0;
const GLASS_OPACITY = 0.25;

/** Water drops shaken off the branches: blue-white, linear luminance about 0.7 (below the bloom threshold). */
const DROP_COLOR = 0xcfe2f0;
const DROPS = { capacity: 120, size: 0.035, gravity: -9.8, life: 1.2 };
const DROPS_PER_SHAKE = 40;
const PETALS_PER_SHAKE = 5;

/** Unlit lamp glass: a dull frosted grey. Lit: warm, linear luminance about 1.0, above the 0.85 bloom threshold. */
const LAMP_OFF = new THREE.Color(0x7d786c);
const LAMP_ON = new THREE.Color(0xffd08a).multiplyScalar(1.5);
const LAMP_COUNT = 5;
const LAMP_HEIGHT = 1.55;
/** Lamps stand in the borders this far off the south path's centreline, alternating sides. */
const LAMP_OFFSET = 2.1;
const LAMP_ZS = [-40.5, -34.5, -29.5, -20.5, -14.5];

/** Roof vent: two panels hinged at the ridge, each this wide (along the ridge) and long (down the slope). */
const VENT_W = 1.4;
const VENT_L = 0.9;
const VENT_OPEN = 0.5;
const VENT_TIME = 0.9;
const VENT_REACH = 3.5;

/** A branch swings at this frequency (Hz) and damping; one shake swings it about BRANCH_KICK rad. */
const BRANCH_HZ = 1.6;
const BRANCH_DAMPING = 2.2;
const BRANCH_KICK = 0.22;

/** The lily pad's lift: radius, tilt, how long it takes, when the bead of water slides off. */
const PAD_R = 0.5;
const PAD_TILT = 0.55;
const PAD_TIME = 1.2;
const PAD_SPILL = 0.45;
const PAD_REFILL = 1.0;

/** The bird: out over BIRD_OUT, looking about until BIRD_BACK, inside again at BIRD_TIME (seconds). */
const BIRD_OUT = 0.3;
const BIRD_BACK = 1.3;
const BIRD_TIME = 1.6;
const BIRD_LOOK = 0.55;

/** A flat triangle (both faces lit with a double-sided material). */
function triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z], 3));
  g.computeVertexNormals();
  return g;
}

/** A transparent glass mesh owning its material. */
function glassMesh(geo: THREE.BufferGeometry, name: string): THREE.Mesh {
  const mat = createPaintedMaterial({ color: GLASS_COLOR, side: THREE.DoubleSide });
  mat.transparent = true;
  mat.opacity = GLASS_OPACITY;
  mat.depthWrite = false;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * The rain garden's interactables (with the greenhouse door, eight in all): the greenhouse roof vent, a flowering
 * branch on a shrub by the south path and a rose spray on the arch (each shakes off 40 drops and a few petals into
 * one shared ParticleBurst), a lily pad on the pond that tips its water off into a ripple, a birdhouse on the tree
 * at the end of the 'birdhouse' walk, a pinwheel in a bed and a switch by the shed door for five lamps along the south path
 * (material colour only, no lights). The lamp posts have colliders; the moving pieces do not. The clutter that
 * does nothing is buildRaingardenClutter.
 */
export function createRaingardenProps(
  layout: RaingardenLayout,
  ripples: RippleRings,
  seatHandle?: { sit?: (seat: SeatSpec) => void; isSitting?: () => boolean },
): RoomBuild {
  const group = new THREE.Group();
  group.name = 'raingarden-props';
  const drops = new ParticleBurst({ ...DROPS, color: DROP_COLOR, seed: RAINGARDEN.seed + 61 });
  drops.points.name = 'raingarden-drops';
  group.add(drops.points);

  const parts: PropPart[] = [
    buildRoofVent(layout),
    buildShrubBranch(layout, drops),
    buildArchSpray(layout, drops),
    buildLilyPad(layout, ripples),
    buildBirdhouse(layout),
    buildPinwheel(layout),
    buildGardenLamps(layout),
    buildEaveBench(layout, seatHandle),
  ];
  const interactables: Interactable[] = [];
  const colliders: Box[] = [];
  const updaters: Array<(dt: number, elapsed: number) => void> = [(dt) => drops.update(dt)];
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
// Greenhouse roof vent: two glazed panels hinged either side of the ridge, pushed open from inside
// ==========================================================================
function buildRoofVent(layout: RaingardenLayout): PropPart {
  const { interior, door, eaveHeight } = layout.greenhouse;
  const [dx, fy, z0] = door.position;
  const z1 = interior.max.z + 0.1;
  const cz = (z0 + z1) / 2;
  const halfD = (z1 - z0) / 2;
  const ridgeY = fy + interior.max.y;
  const pitch = Math.atan2(ridgeY - (fy + eaveHeight), halfD);
  const vent = new THREE.Group();
  vent.name = 'raingarden-roof-vent';

  // Each hinge sits on the glass just off the ridge beam; the panel lies along its local +Z, down the slope.
  const off = 0.08;
  const hinges = [-1, 1].map((s) => {
    const hinge = new THREE.Group();
    hinge.rotation.order = 'YXZ';
    hinge.rotation.y = s > 0 ? 0 : Math.PI;
    hinge.rotation.x = pitch;
    hinge.position.set(dx, ridgeY - off * Math.tan(pitch) + 0.012, cz + s * off);
    const frame = new PieceCollector()
      .box(0.05, 0.05, VENT_L, COLORS.iron, -VENT_W / 2 + 0.025, 0.03, VENT_L / 2)
      .box(0.05, 0.05, VENT_L, COLORS.iron, VENT_W / 2 - 0.025, 0.03, VENT_L / 2)
      .box(VENT_W, 0.05, 0.05, COLORS.iron, 0, 0.03, 0.025)
      .box(VENT_W, 0.05, 0.05, COLORS.iron, 0, 0.03, VENT_L - 0.025)
      .box(0.03, 0.04, VENT_L - 0.1, COLORS.iron, 0, 0.03, VENT_L / 2)
      .build(`raingarden-roof-vent-frame-${s > 0 ? 'north' : 'south'}`, 0x1e2623, false);
    const glass = glassMesh(
      new THREE.BoxGeometry(VENT_W - 0.08, 0.012, VENT_L - 0.08).translate(0, 0.03, VENT_L / 2),
      `raingarden-roof-vent-glass-${s > 0 ? 'north' : 'south'}`,
    );
    hinge.add(frame, glass);
    vent.add(hinge);
    return hinge;
  });

  const toggle = new Toggle(VENT_TIME, false);
  return {
    object: vent,
    interactables: [{
      object: vent,
      reach: VENT_REACH,
      prompt: () => (toggle.open ? '关上天窗' : '推开天窗'),
      interact: () => toggle.toggle(),
    }],
    update(dt) {
      toggle.update(dt);
      for (const h of hinges) h.rotation.x = pitch - VENT_OPEN * toggle.t;
    },
  };
}

// ==========================================================================
// Flowering branches: shaken, they swing and drop their water (and a few petals)
// ==========================================================================

/**
 * A swinging branch: `pivot` turns about its local axes by the swing angle (weights per axis); a shake kicks the
 * swing (ignored while it still swings a full shake's worth) and empties drops and petals at `origin`.
 */
function shakeable(pivot: THREE.Group, axes: THREE.Vector3, origin: THREE.Vector3, petal: number, drops: ParticleBurst):
  { item: Interactable; update(dt: number): void } {
  const swing = cappedSwing(BRANCH_HZ, BRANCH_DAMPING, BRANCH_KICK);
  return {
    item: {
      object: pivot,
      prompt: () => '摇一摇花枝',
      interact: () => {
        drops.emit(origin, DROPS_PER_SHAKE, 1.2, 0.4);
        drops.emit(origin, PETALS_PER_SHAKE, 0.8, 0.35, petal);
        swing.kick();
      },
    },
    update(dt: number) {
      swing.update(dt);
      pivot.rotation.set(axes.x * swing.angle, axes.y * swing.angle, axes.z * swing.angle);
    },
  };
}

/** A flowering branch reaching out of the shrub nearest (5.2, -17) toward the south path, at about hand height. */
function buildShrubBranch(layout: RaingardenLayout, drops: ParticleBurst): PropPart {
  const sh = layout.shrubs.reduce((a, b) => (Math.hypot(b.x - 5.2, b.z + 17) < Math.hypot(a.x - 5.2, a.z + 17) ? b : a));
  const r = sh.radius;
  const toward = sh.x > 0 ? -1 : 1;
  const base = new THREE.Group();
  base.name = 'raingarden-branch-shrub-base';
  base.position.set(sh.x + toward * 0.45 * r, layout.heightAt(sh.x, sh.z) + 0.75 * r, sh.z);
  base.rotation.y = toward < 0 ? Math.PI : 0; // local +X toward the path
  const pivot = new THREE.Group();
  pivot.name = 'raingarden-branch-shrub';
  base.add(pivot);

  // Along local +X, rising and then nodding at the tip, with two side twigs.
  const wood = new PieceCollector();
  const bloom = new PieceCollector();
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const pts = [v(0, 0, 0), v(0.55, 0.22, 0.05), v(1.05, 0.38, -0.02), v(1.45, 0.34, 0.04)];
  for (let i = 0; i < pts.length - 1; i++) stick(wood, pts[i], pts[i + 1], 0.035 - i * 0.008, 0.027 - i * 0.008, COLORS.woodDark);
  stick(wood, v(0.6, 0.23, 0.05), v(0.95, 0.42, 0.3), 0.016, 0.01, COLORS.woodDark, 5);
  stick(wood, v(0.9, 0.35, -0.02), v(1.2, 0.5, -0.28), 0.014, 0.009, COLORS.woodDark, 5);
  const leaves: Array<[number, number, number, number]> = [
    [0.45, 0.24, 0.12, 0.11], [0.7, 0.33, -0.1, 0.12], [0.95, 0.44, 0.28, 0.1], [1.15, 0.45, 0.1, 0.12],
    [1.2, 0.5, -0.26, 0.1], [1.4, 0.4, -0.08, 0.11], [1.0, 0.3, -0.14, 0.1],
  ];
  leaves.forEach(([x, y, z, s], k) => wood.add(ico(s), k % 2 ? COLORS.leaf : COLORS.leafLight, x, y, z));
  const flowers: Array<[number, number, number]> = [
    [0.98, 0.5, 0.32], [1.22, 0.56, -0.3], [1.48, 0.42, 0.06], [1.3, 0.48, 0.16], [1.1, 0.5, -0.06], [0.75, 0.42, 0.02],
  ];
  flowers.forEach(([x, y, z], k) => {
    bloom.add(ico(0.06), k % 3 ? COLORS.blossomPink : COLORS.blossomWhite, x, y, z);
    bloom.add(ico(0.025), COLORS.lilyHeart, x, y + 0.04, z);
  });
  pivot.add(wood.build('raingarden-branch-shrub-wood', 0x26331f, false), bloom.build('raingarden-branch-shrub-blossom', undefined, false));

  base.updateMatrixWorld(true);
  const origin = pivot.localToWorld(new THREE.Vector3(1.05, 0.42, 0));
  const shake = shakeable(pivot, new THREE.Vector3(0, 0.4, 1), origin, COLORS.blossomPink, drops);
  return { object: base, interactables: [shake.item], update: (dt) => shake.update(dt) };
}

/** A spray of roses hanging from the arch's top on the side facing the shed, swinging across the path. */
function buildArchSpray(layout: RaingardenLayout, drops: ParticleBurst): PropPart {
  const [ax, az] = layout.arbour.center;
  const half = layout.arbour.span / 2;
  const u = 0.55; // across the arch from its centre, as a fraction of the half span
  const archY = ARCH_LEG + Math.sqrt(1 - u * u) * half * ARCH_RISE;
  const pivot = new THREE.Group();
  pivot.name = 'raingarden-branch-arch';
  pivot.position.set(ax - u * half, archY - 0.02, az - layout.arbour.depth / 2 - 0.09);

  const wood = new PieceCollector();
  const bloom = new PieceCollector();
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const canes = [
    [v(0, 0, 0), v(0.05, -0.35, -0.06), v(0.02, -0.72, -0.1)],
    [v(0, 0, 0), v(-0.14, -0.28, -0.04), v(-0.2, -0.55, -0.12)],
    [v(0.02, 0, 0), v(0.2, -0.25, -0.02), v(0.28, -0.48, -0.08)],
  ];
  for (const cane of canes) for (let i = 0; i < cane.length - 1; i++) stick(wood, cane[i], cane[i + 1], 0.016, 0.012, COLORS.stem, 5);
  canes.forEach((cane, c) => {
    for (let k = 0; k < 4; k++) {
      const t = (k + 1) / 4;
      const p = cane[1].clone().lerp(cane[2], t).add(cane[0].clone().lerp(cane[1], t)).multiplyScalar(0.5);
      wood.add(ico(0.075), (k + c) % 2 ? COLORS.leafDark : COLORS.leaf, p.x + 0.05, p.y, p.z - 0.03);
      if (k % 2 === 1 || k === 3) bloom.add(ico(0.065), (k + c) % 3 ? COLORS.rose : COLORS.roseLight, p.x - 0.03, p.y - 0.04, p.z - 0.06);
    }
    const tip = cane[cane.length - 1];
    bloom.add(ico(0.075), c === 1 ? COLORS.roseLight : COLORS.rose, tip.x, tip.y - 0.03, tip.z - 0.02);
  });
  pivot.add(wood.build('raingarden-branch-arch-wood', 0x26331f, false), bloom.build('raingarden-branch-arch-roses', undefined, false));

  pivot.updateMatrixWorld(true);
  const origin = pivot.localToWorld(new THREE.Vector3(0.03, -0.42, -0.06));
  const shake = shakeable(pivot, new THREE.Vector3(1, 0, 0.3), origin, COLORS.roseLight, drops);
  return { object: pivot, interactables: [shake.item], update: (dt) => shake.update(dt) };
}

// ==========================================================================
// Lily pad by the south rim of the pond: tipped, it lifts its outer side and spills its water into a ripple
// ==========================================================================
function buildLilyPad(layout: RaingardenLayout, ripples: RippleRings): PropPart {
  const { pond } = layout;
  const a = -Math.PI / 2 + 0.25;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  // Pivot on the pad's inner rim (toward the pond's centre); the pad reaches out toward the coping along local +X.
  const rimR = pond.radius - 0.1 - 2 * PAD_R;
  const yaw = new THREE.Group();
  yaw.name = 'raingarden-lilypad-base';
  yaw.position.set(pond.center[0] + ca * rimR, pond.waterY + 0.025, pond.center[1] + sa * rimR);
  yaw.rotation.y = -a;
  const tilt = new THREE.Group();
  tilt.name = 'raingarden-lilypad';
  yaw.add(tilt);

  const leaf = new PieceCollector();
  const disc = new THREE.CircleGeometry(PAD_R, 16, 0.3, Math.PI * 2 - 0.3);
  disc.rotateX(-Math.PI / 2);
  // The notch faces the pivot side, as a pad's slit runs to its stem.
  leaf.add(disc, COLORS.pad, PAD_R, 0, 0, Math.PI - 0.15);
  const ring = new THREE.RingGeometry(PAD_R * 0.55, PAD_R * 0.6, 16, 1, 0.3, Math.PI * 2 - 0.3);
  ring.rotateX(-Math.PI / 2);
  leaf.add(ring, COLORS.padDark, PAD_R, 0.002, 0, Math.PI - 0.15);
  // A water lily on the outer half.
  const fx = PAD_R * 1.35;
  for (let k = 0; k < 6; k++) {
    const pa = (k / 6) * Math.PI * 2;
    leaf.add(new THREE.ConeGeometry(0.045, 0.13, 4), COLORS.lily, fx + Math.cos(pa) * 0.05, 0.05, Math.sin(pa) * 0.05, -pa + Math.PI / 2, 0, -0.7);
  }
  leaf.sphere(0.03, COLORS.lilyHeart, fx, 0.06, 0, 6);
  const leafMesh = leaf.build('raingarden-lilypad-leaf', undefined, false);
  (leafMesh.material as THREE.Material).side = THREE.DoubleSide;
  tilt.add(leafMesh);

  const beadRest = new THREE.Vector3(PAD_R * 0.8, 0.02, 0.08);
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 6).scale(1, 0.4, 1), createPaintedMaterial({ color: COLORS.bead }));
  bead.name = 'raingarden-lilypad-bead';
  bead.castShadow = false;
  bead.position.copy(beadRest);
  tilt.add(bead);

  const pulse = new Pulse(PAD_TIME);
  let age = Infinity;
  let spilled = true;
  const spillAt = new THREE.Vector2(pond.center[0] + ca * (rimR - 0.12), pond.center[1] + sa * (rimR - 0.12));
  return {
    object: yaw,
    interactables: [{
      object: tilt,
      prompt: () => (age < PAD_TIME ? null : '拨一下荷叶'),
      interact: () => {
        if (age < PAD_TIME) return;
        age = 0;
        spilled = false;
        pulse.trigger();
      },
    }],
    update(dt) {
      if (age === Infinity) return;
      age += dt;
      pulse.update(dt);
      tilt.rotation.z = PAD_TILT * pulse.t;
      if (age < PAD_SPILL) {
        // The bead slides down toward the low (pivot) side...
        const s = smooth(age / PAD_SPILL);
        bead.position.set(beadRest.x * (1 - s) + 0.04 * s, beadRest.y, beadRest.z * (1 - s));
        bead.scale.setScalar(1);
      } else {
        if (!spilled) {
          // ... and runs off into the pond.
          spilled = true;
          ripples.spawn(spillAt.x, spillAt.y, 0.8);
        }
        // Then the rain slowly fills a new one.
        bead.position.copy(beadRest);
        bead.scale.setScalar(smooth((age - PAD_TIME) / PAD_REFILL));
      }
      if (age >= PAD_TIME + PAD_REFILL) {
        age = Infinity;
        tilt.rotation.z = 0;
        bead.scale.setScalar(1);
      }
    },
  };
}

// ==========================================================================
// Birdhouse on the tree at the end of the 'birdhouse' walk, facing it: knocked, a little bird looks out and back in
// ==========================================================================
function buildBirdhouse(layout: RaingardenLayout): PropPart {
  const walk = layout.paths.birdhouse;
  const [ex, , ez] = walk[walk.length - 1];
  const tree = layout.trees.reduce((a, b) => (Math.hypot(b.x - ex, b.z - ez) < Math.hypot(a.x - ex, a.z - ez) ? b : a));
  const dir = new THREE.Vector2(ex - tree.x, ez - tree.z).normalize();
  const W = 0.26;
  const H = 0.3;
  const D = 0.24;
  // Back board against the bark (the trunk is about 0.3 x scale - 0.05 in radius at this height).
  const out = 0.3 * tree.scale - 0.05 + D / 2 + 0.03;
  const house = new THREE.Group();
  house.name = 'raingarden-birdhouse';
  house.position.set(tree.x + dir.x * out, layout.heightAt(tree.x, tree.z) + 1.55, tree.z + dir.y * out);
  house.rotation.y = Math.atan2(dir.x, dir.y); // local +Z faces the walk

  const pitch = 0.6;
  const roofLen = (W / 2) / Math.cos(pitch) + 0.06;
  const body = new PieceCollector()
    .box(W, H, D, COLORS.house, 0, 0, 0)
    .box(0.08, 0.5, 0.03, COLORS.woodDark, 0, 0, -D / 2 - 0.015)
    .box(roofLen, 0.025, D + 0.08, COLORS.houseRoof, -Math.cos(pitch) * roofLen / 2 + 0.01, H / 2 + Math.sin(pitch) * roofLen / 2, 0, 0, 0, pitch)
    .box(roofLen, 0.025, D + 0.08, COLORS.houseRoof, Math.cos(pitch) * roofLen / 2 - 0.01, H / 2 + Math.sin(pitch) * roofLen / 2, 0, 0, 0, -pitch)
    .add(triangle(new THREE.Vector3(-W / 2, H / 2, D / 2), new THREE.Vector3(W / 2, H / 2, D / 2), new THREE.Vector3(0, H / 2 + Math.tan(pitch) * W / 2, D / 2)), COLORS.house)
    .add(triangle(new THREE.Vector3(W / 2, H / 2, -D / 2), new THREE.Vector3(-W / 2, H / 2, -D / 2), new THREE.Vector3(0, H / 2 + Math.tan(pitch) * W / 2, -D / 2)), COLORS.house)
    .add(new THREE.CircleGeometry(0.045, 12), COLORS.hole, 0, 0.04, D / 2 + 0.002)
    .cyl(0.008, 0.008, 0.08, COLORS.woodDark, 0, -0.05, D / 2 + 0.04, 5, Math.PI / 2)
    .build('raingarden-birdhouse-box', 0x2b2520, false);
  house.add(body);

  // The bird: a round head with a beak and two eyes, hidden inside until knocked.
  const restZ = D / 2 - 0.07;
  const outZ = D / 2 + 0.04;
  const holder = new THREE.Group();
  holder.name = 'raingarden-bird-holder';
  holder.position.set(0, 0.04, restZ);
  holder.visible = false;
  const bird = new PieceCollector()
    .sphere(0.042, COLORS.bird, 0, 0, 0, 8)
    .sphere(0.03, COLORS.birdChest, 0, -0.018, 0.022, 7)
    .add(new THREE.ConeGeometry(0.012, 0.035, 5), COLORS.beak, 0, 0, 0.052, 0, Math.PI / 2)
    .sphere(0.007, COLORS.eye, -0.022, 0.012, 0.03, 5)
    .sphere(0.007, COLORS.eye, 0.022, 0.012, 0.03, 5)
    .build('raingarden-bird', undefined, false);
  holder.add(bird);
  house.add(holder);

  let t = Infinity;
  return {
    object: house,
    interactables: [{
      object: house,
      prompt: () => (t < BIRD_TIME ? null : '敲敲鸟屋'),
      interact: () => {
        if (t < BIRD_TIME) return;
        t = 0;
        holder.visible = true;
      },
    }],
    update(dt) {
      if (t >= BIRD_TIME) return;
      t += dt;
      // The knock rattles the box a little.
      body.rotation.z = 0.05 * Math.sin(t * 45) * Math.exp(-t * 9);
      let e: number;
      if (t < BIRD_OUT) e = smooth(t / BIRD_OUT);
      else if (t < BIRD_BACK) e = 1;
      else e = 1 - smooth((t - BIRD_BACK) / (BIRD_TIME - BIRD_BACK));
      holder.position.z = restZ + (outZ - restZ) * e;
      const look = (t - BIRD_OUT) / (BIRD_BACK - BIRD_OUT);
      holder.rotation.y = look > 0 && look < 1 ? BIRD_LOOK * Math.sin(look * Math.PI * 2) : 0;
      if (t >= BIRD_TIME) {
        holder.visible = false;
        holder.position.z = restZ;
        holder.rotation.y = 0;
        body.rotation.z = 0;
      }
    },
  };
}

// ==========================================================================
// Pinwheel on a stick in a bed by the south path
// ==========================================================================
function buildPinwheel(layout: RaingardenLayout): PropPart {
  const bed = layout.flowerBeds[0];
  const toward = bed.center[0] > 0 ? -1 : 1;
  const x = bed.center[0] + toward * (bed.radius - 1.2);
  const z = bed.center[1];
  const wheel = new THREE.Group();
  wheel.name = 'raingarden-pinwheel';
  wheel.position.set(x, layout.heightAt(x, z), z);
  wheel.rotation.y = toward > 0 ? 0 : Math.PI; // local +X faces the path
  // Tall enough to stand clear of the bed's flowers.
  const hubY = 1.4;
  wheel.add(new PieceCollector()
    .cyl(0.014, 0.018, hubY + 0.05, COLORS.woodLight, 0, (hubY + 0.05) / 2 - 0.05, 0, 6)
    .cyl(0.012, 0.012, 0.06, COLORS.woodLight, 0.03, hubY, 0, 6, 0, Math.PI / 2)
    .sphere(0.028, COLORS.bladeYellow, 0.075, hubY, 0, 8)
    .build('raingarden-pinwheel-stick', 0x3a2e22, false));

  // Four curled blades in the rotor's YZ plane, spinning about its local X.
  const rotor = new THREE.Group();
  rotor.position.set(0.06, hubY, 0);
  const blades = new PieceCollector();
  const tones = [COLORS.bladeRed, COLORS.bladeYellow, COLORS.bladeBlue, COLORS.bladeWhite];
  const at = (rad: number, ang: number, xo = 0) => new THREE.Vector3(xo, Math.sin(ang) * rad, Math.cos(ang) * rad);
  for (let k = 0; k < 4; k++) {
    const f = (k * Math.PI) / 2;
    blades.add(triangle(at(0.02, f + 0.6), at(0.27, f), at(0.19, f + 0.75, -0.045)), tones[k]);
    blades.add(triangle(at(0.02, f + 0.6), at(0.19, f + 0.75, -0.045), at(0.07, f + 1.25)), tones[k]);
  }
  const bladeMesh = blades.build('raingarden-pinwheel-blades', undefined, false);
  (bladeMesh.material as THREE.Material).side = THREE.DoubleSide;
  rotor.add(bladeMesh);
  wheel.add(rotor);

  const spinner = new Spinner(0.7);
  let breeze = 0;
  return {
    object: wheel,
    interactables: [{
      object: wheel,
      prompt: () => '转一下小风车',
      interact: () => spinner.kick(10),
    }],
    update(dt, elapsed) {
      spinner.update(dt);
      // The rain's light breeze turns it slowly, linked with the global wind wave (L1).
      const gust = 0.55 + 0.9 * windUniforms.uMacroGust.value;
      breeze += dt * (0.45 + 0.35 * Math.sin(elapsed * 0.7)) * gust;
      rotor.rotation.x = spinner.angle + breeze;
    },
  };
}

// ==========================================================================
// Garden lamps along the south path and their switch by the shed door
// ==========================================================================
function buildGardenLamps(layout: RaingardenLayout): PropPart {
  const object = new THREE.Group();
  object.name = 'raingarden-lamps';
  const colliders: Box[] = [];
  // One post (base, column, collar, three struts round the globe, a little roof), copied to every lamp.
  const post = new PieceCollector()
    .box(0.14, 0.12, 0.14, COLORS.ironDark, 0, 0.06, 0)
    .cyl(0.032, 0.04, LAMP_HEIGHT, COLORS.iron, 0, LAMP_HEIGHT / 2, 0, 7)
    .cyl(0.07, 0.05, 0.05, COLORS.ironDark, 0, LAMP_HEIGHT + 0.01, 0, 8)
    .add(new THREE.ConeGeometry(0.15, 0.12, 6), COLORS.ironDark, 0, LAMP_HEIGHT + 0.27, 0)
    .sphere(0.02, COLORS.ironDark, 0, LAMP_HEIGHT + 0.35, 0, 6);
  for (let s = 0; s < 3; s++) {
    const a = (s / 3) * Math.PI * 2;
    post.box(0.012, 0.2, 0.012, COLORS.ironDark, Math.cos(a) * 0.1, LAMP_HEIGHT + 0.12, Math.sin(a) * 0.1);
  }
  const posts = post.build('raingarden-lamp-posts');
  const copies: THREE.BufferGeometry[] = [];
  const glassGeo = new THREE.SphereGeometry(0.1, 12, 8);
  const glassMat = new THREE.MeshBasicMaterial({ color: LAMP_OFF.clone() });
  for (let k = 0; k < LAMP_COUNT; k++) {
    const x = (k % 2 === 0 ? -1 : 1) * LAMP_OFFSET;
    const z = LAMP_ZS[k];
    const y = layout.heightAt(x, z);
    copies.push(posts.geometry.clone().translate(x, y, z));
    const glass = new THREE.Mesh(glassGeo, glassMat);
    glass.name = `raingarden-lamp-glass-${k}`;
    glass.position.set(x, y + LAMP_HEIGHT + 0.12, z);
    glass.castShadow = false;
    glass.receiveShadow = false;
    object.add(glass);
    colliders.push({ center: [x, y + 0.85, z], size: [0.16, 1.7, 0.16] });
  }
  const merged = mergeGeometries(copies, false);
  for (const g of copies) g.dispose();
  if (!merged) throw new Error('raingarden: failed to merge the lamp posts');
  posts.geometry.dispose();
  posts.geometry = merged;
  addOutline(posts, new THREE.Color(0x1e2623));
  object.add(posts);

  // The switch on the shed's front wall, beside the return door's frame.
  const zFront = layout.shed.center[2] + layout.shed.size[2] / 2;
  const sw = new THREE.Group();
  sw.name = 'raingarden-lamp-switch';
  sw.position.set(layout.returnDoor.position[0] - (PORTAL.doorWidth / 2 + 0.12 + 0.28), 1.3, zFront);
  sw.add(new PieceCollector()
    .box(0.16, 0.24, 0.03, COLORS.plate, 0, 0, 0.015)
    .box(0.06, 0.1, 0.02, 0x8a8478, 0, 0, 0.035)
    .build('raingarden-lamp-switch-plate', 0x4a463e, false));
  const leverPivot = new THREE.Group();
  leverPivot.position.set(0, 0, 0.045);
  leverPivot.add(new PieceCollector()
    .cyl(0.012, 0.014, 0.08, COLORS.brass, 0, 0.04, 0, 6)
    .sphere(0.018, COLORS.brass, 0, 0.085, 0, 6)
    .build('raingarden-lamp-switch-lever', undefined, false));
  sw.add(leverPivot);
  object.add(sw);

  const savedLamps = loadWorldMemory().raingardenLamps;
  const lever = new Toggle(0.15, savedLamps);
  let lit = savedLamps;
  const LEVER_OFF = Math.PI - 0.5;
  const LEVER_ON = 0.5;
  leverPivot.rotation.x = lit ? LEVER_ON : LEVER_OFF;
  if (lit) glassMat.color.copy(LAMP_ON);
  return {
    object,
    interactables: [{
      object: sw,
      prompt: () => (lit ? '熄灭园灯' : '点亮园灯'),
      interact: () => {
        lit = !lit;
        lever.toggle();
        glassMat.color.copy(lit ? LAMP_ON : LAMP_OFF);
        patchWorldMemory({ raingardenLamps: lit });
      },
    }],
    colliders,
    update(dt) {
      lever.update(dt);
      leverPivot.rotation.x = LEVER_OFF + (LEVER_ON - LEVER_OFF) * lever.t;
    },
  };
}

// ==========================================================================
// Bench under the shed eaves, looking out over the rainy garden (W4)
// ==========================================================================
function buildEaveBench(
  layout: RaingardenLayout,
  seatHandle?: { sit?: (seat: SeatSpec) => void; isSitting?: () => boolean },
): PropPart {
  const zFront = layout.shed.center[2] + layout.shed.size[2] / 2;
  const doorX = layout.returnDoor.position[0];
  const frameOut = PORTAL.doorWidth / 2 + 0.12;
  const bx = doorX + frameOut + 0.62;
  const bz = zFront + 0.3;
  const bench = buildWoodenBench({
    name: 'raingarden-bench',
    x: bx,
    y: 0,
    z: bz,
    yaw: Math.PI, // faces +Z out across the garden, rose arch, pond and greenhouse
    length: 1.05,
    depth: 0.38,
    seatHeight: 0.45,
    backrest: true,
    woodColor: COLORS.woodLight,
    legColor: COLORS.wood,
    outlineColor: 0x2b2520,
  });
  return {
    object: bench.mesh,
    colliders: [bench.collider],
    interactables: [
      createSeat({
        id: 'raingarden-eave',
        object: bench.mesh,
        seatPos: new THREE.Vector3(bx, 0.45, bz),
        yaw: Math.PI,
        pitch: -0.02,
        standPos: new THREE.Vector3(bx, 0, bz + 0.95),
        onSit: seatHandle?.sit,
        isSitting: seatHandle?.isSitting,
      }),
    ],
  };
}

// ==========================================================================
// Clutter that does nothing
// ==========================================================================

/**
 * Rain boots and a furled umbrella against the shed wall, a watering can by the greenhouse door, a wheelbarrow
 * and a stack of pots on the lawn east of the shed. (The bench under the window lives in createRaingardenProps.)
 */
export function buildRaingardenClutter(layout: RaingardenLayout): { mesh: THREE.Mesh; colliders: Box[] } {
  const c = new PieceCollector();
  const colliders: Box[] = [];
  const zFront = layout.shed.center[2] + layout.shed.size[2] / 2;
  const doorX = layout.returnDoor.position[0];
  const frameOut = PORTAL.doorWidth / 2 + 0.12;

  // Rain boots under the switch.
  const bootX = doorX - frameOut - 0.24;
  for (const s of [-1, 1]) {
    const x = bootX + s * 0.08;
    c.cyl(0.055, 0.06, 0.3, COLORS.boots, x, 0.17, zFront + 0.16, 8);
    c.box(0.11, 0.07, 0.22, COLORS.bootsDark, x, 0.035, zFront + 0.2);
  }

  // A furled umbrella leaning on the wall beyond the boots.
  const ux = doorX - frameOut - 0.6;
  const lean = -0.28;
  const along = (d: number) => [zFront + 0.27 + Math.sin(lean) * d, Math.cos(lean) * d] as const;
  {
    const [z, y] = along(0.42);
    c.add(new THREE.ConeGeometry(0.055, 0.62, 8).rotateX(Math.PI), COLORS.umbrella, ux, y, z, 0, lean);
    const [zs, ys] = along(0.82);
    c.cyl(0.008, 0.008, 0.2, COLORS.woodDark, ux, ys, zs, 5, lean);
    const [zh, yh] = along(0.95);
    c.add(new THREE.TorusGeometry(0.035, 0.01, 5, 10, Math.PI), COLORS.woodDark, ux, yh, zh, Math.PI / 2, lean, 0);
  }

  // A watering can by the greenhouse door.
  const [gx, gy, gz] = layout.greenhouse.door.position;
  const cx = gx + 1.3;
  const cz = gz - 0.5;
  c.cyl(0.12, 0.14, 0.24, COLORS.can, cx, gy + 0.12, cz, 10);
  c.cyl(0.015, 0.02, 0.32, COLORS.can, cx + 0.2, gy + 0.2, cz, 6, 0, -0.9);
  c.cone(0.035, 0.05, COLORS.can, cx + 0.33, gy + 0.3, cz, 6);
  c.add(new THREE.TorusGeometry(0.09, 0.012, 5, 10, Math.PI), COLORS.can, cx - 0.02, gy + 0.24, cz);

  // A wheelbarrow and a stack of pots on the lawn east of the shed.
  const wx = 5.3;
  const wz = -41.8;
  const wy = layout.heightAt(wx, wz);
  c.box(0.6, 0.06, 0.75, COLORS.barrow, wx, wy + 0.38, wz);
  c.box(0.6, 0.24, 0.05, COLORS.barrow, wx, wy + 0.5, wz + 0.38, 0, 0.35);
  c.box(0.6, 0.2, 0.05, COLORS.barrow, wx, wy + 0.48, wz - 0.38, 0, -0.2);
  for (const s of [-1, 1]) {
    c.box(0.05, 0.22, 0.8, COLORS.barrow, wx + s * 0.3, wy + 0.49, wz, 0, 0, 0);
    c.box(0.04, 0.04, 1.2, COLORS.wood, wx + s * 0.24, wy + 0.34, wz - 0.25, 0, -0.12);
    c.box(0.04, 0.3, 0.04, COLORS.wood, wx + s * 0.24, wy + 0.15, wz - 0.3);
  }
  c.add(new THREE.TorusGeometry(0.15, 0.04, 6, 12), COLORS.wheel, wx, wy + 0.17, wz + 0.55, Math.PI / 2);
  c.add(ico(0.18).scale(1.4, 0.5, 1.6), 0x4a3b30, wx, wy + 0.45, wz + 0.02);
  colliders.push({ center: [wx, wy + 0.35, wz], size: [0.7, 0.7, 1.4] });
  const px = wx + 1.0;
  const pz = wz - 0.8;
  const py = layout.heightAt(px, pz);
  for (let k = 0; k < 3; k++) c.cyl(0.15, 0.12, 0.2, k % 2 ? COLORS.potDark : COLORS.pot, px, py + 0.1 + k * 0.1, pz, 9);
  c.cyl(0.12, 0.09, 0.18, COLORS.pot, px + 0.35, py + 0.09, pz + 0.1, 8);
  c.add(ico(0.12), COLORS.leafLight, px + 0.35, py + 0.24, pz + 0.1);
  c.cyl(0.1, 0.08, 0.15, COLORS.potDark, px + 0.2, py + 0.08, pz + 0.35, 8, 0, 1.3);

  return { mesh: c.build('raingarden-clutter', 0x2b2520), colliders };
}
