import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { INTERIOR } from '../../config';
import { loadWorldMemory, patchWorldMemory } from '../../core/settings';
import type { Interactable } from '../../interact/Interactable';
import { Toggle } from '../../interact/behaviours';
import { DoorShut, inDoorClearance } from '../../interact/doorShut';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import { disposeObject3D } from '../../render/dispose';
import { PieceCollector } from '../../render/meshUtil';
import { createPaintedMaterial } from '../../render/painted';
import type { Box } from '../interior/layout';
import type { RoomBuild } from '../RoomBuild';
import { ico } from '../world/propKit';
import type { RaingardenLayout } from './layout';

const COLORS = {
  iron: 0x3d4c46,
  ironDark: 0x2a3531,
  brick: 0x8a5a48,
  brickCap: 0x9a8c7c,
  floor: 0x7b6a5c,
  bench: 0x7a5b40,
  benchDark: 0x54402e,
  pot: 0xb06a48,
  potDark: 0x8a4f36,
  soil: 0x4a3a2c,
  seedling: 0x6f9a4a,
  leaf: 0x3f7a45,
  leafLight: 0x5c9650,
  leafDark: 0x2f5e3a,
  trunk: 0x6b5340,
  bloom: 0xd46a7a,
};
/** Pale green-tinted glass at about a quarter opacity; lit, it stays far below the bloom threshold. */
const GLASS_COLOR = 0xd5e7e0;
const GLASS_OPACITY = 0.25;

/** Brick plinth under the glass. */
const PLINTH_H = 0.5;
const PLINTH_T = 0.24;
/** Doorway in the middle of the south wall. */
const DOOR_W = 1.2;
const DOOR_H = 2.3;
const DOOR_SWING = THREE.MathUtils.degToRad(100);
const POST = 0.08;

export interface Greenhouse extends RoomBuild {
  /** Feet of the player, for the door's close clearance; call every frame before interaction. */
  setPlayer(feet: THREE.Vector3Like): void;
  /** The door's eased openness, 0 (shut) .. 1 (open). */
  readonly doorOpenness: number;
}

/** A box geometry posed with an Euler (rotX, rotY; YXZ like PieceCollector) at (x, y, z), for the glass. */
function pane(w: number, h: number, d: number, x: number, y: number, z: number, rotX = 0, rotY = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.deleteAttribute('uv');
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, 0, 'YXZ'));
  m.setPosition(x, y, z);
  return g.applyMatrix4(m);
}

/** A flat triangle (double-sided material) for the gable glass. */
function triangle(a: [number, number, number], b: [number, number, number], c: [number, number, number]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The glass greenhouse in the north of the garden: a brick plinth, dark iron frame and glazing bars, tinted glass
 * (one transparent mesh, casting no shadow), a gable roof and a hinged glass door (Toggle(INTERIOR.doorSwingTime),
 * swinging inward) whose shut collider (DoorShut, as PortalDoor's) is in the doorway only while fully shut. The door cannot be
 * closed while the player stands within PORTAL.closeClearance of the threshold, and swings back open if they step into
 * that clearance while it closes. Walls and roof have colliders. The benches
 * and plants inside are buildGreenhousePlants (built in their own load stage).
 */
export function createGreenhouse(layout: RaingardenLayout, physics: PhysicsWorld): Greenhouse {
  const group = new THREE.Group();
  group.name = 'raingarden-greenhouse';
  const { interior, door } = layout.greenhouse;
  const [dx, fy, dz] = door.position;
  const x0 = interior.min.x - 0.1;
  const x1 = interior.max.x + 0.1;
  const z0 = dz;
  const z1 = interior.max.z + 0.1;
  const ridgeY = fy + interior.max.y;
  /** Glass walls up to the eave, then a gable roof (ridge along X) to the interior box's top. */
  const eaveH = layout.greenhouse.eaveHeight;
  const eaveY = fy + eaveH;
  const cz = (z0 + z1) / 2;
  const halfD = (z1 - z0) / 2;
  const pitch = Math.atan2(ridgeY - eaveY, halfD);
  const slopeLen = Math.hypot(ridgeY - eaveY, halfD);
  const colliders: Box[] = [];
  const addBox = (ax: number, bx: number, ay: number, by: number, az: number, bz: number): void => {
    colliders.push({ center: [(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2], size: [bx - ax, by - ay, bz - az] });
  };

  // ==========================================================================
  // Frame: plinth, floor, posts, rails, rafters, ridge
  // ==========================================================================
  const frame = new PieceCollector();
  const doorL = dx - DOOR_W / 2;
  const doorR = dx + DOOR_W / 2;
  const py = fy + PLINTH_H / 2;
  // Plinth: south (split at the door), north, west, east, with a stone cap.
  const plinth = (w: number, d: number, x: number, z: number): void => {
    frame.box(w, PLINTH_H, d, COLORS.brick, x, py, z);
    frame.box(w + 0.04, 0.06, d + 0.06, COLORS.brickCap, x, fy + PLINTH_H + 0.03, z);
  };
  plinth(doorL - POST - x0, PLINTH_T, (x0 + doorL - POST) / 2, z0);
  plinth(x1 - doorR - POST, PLINTH_T, (doorR + POST + x1) / 2, z0);
  plinth(x1 - x0, PLINTH_T, (x0 + x1) / 2, z1);
  plinth(PLINTH_T, z1 - z0, x0, cz);
  plinth(PLINTH_T, z1 - z0, x1, cz);
  frame.box(x1 - x0 - 0.2, 0.03, z1 - z0 - 0.2, COLORS.floor, (x0 + x1) / 2, fy + 0.015, cz);

  // Posts along the long walls every ~1.5 m and the short walls every ~1.75 m; the door jambs.
  const postH = eaveH - PLINTH_H;
  const postY = fy + PLINTH_H + postH / 2;
  const longN = Math.round((x1 - x0) / 1.5);
  for (let i = 0; i <= longN; i++) {
    const x = x0 + ((x1 - x0) * i) / longN;
    if (x > doorL - 0.3 && x < doorR + 0.3) continue;
    frame.box(POST, postH, POST, COLORS.iron, x, postY, z0);
    frame.box(POST, postH, POST, COLORS.iron, x, postY, z1);
    // Rafters up both slopes to the ridge.
    frame.box(POST, POST, slopeLen, COLORS.iron, x, (eaveY + ridgeY) / 2 + 0.03, z0 + halfD / 2, 0, -pitch);
    frame.box(POST, POST, slopeLen, COLORS.iron, x, (eaveY + ridgeY) / 2 + 0.03, z1 - halfD / 2, 0, pitch);
  }
  const shortN = Math.round((z1 - z0) / 1.75);
  for (let i = 1; i < shortN; i++) {
    const z = z0 + ((z1 - z0) * i) / shortN;
    const h = eaveY + (ridgeY - eaveY) * (1 - Math.abs(z - cz) / halfD) - fy - PLINTH_H;
    for (const x of [x0, x1]) frame.box(POST, h, POST, COLORS.iron, x, fy + PLINTH_H + h / 2, z);
  }
  // Door jambs and lintel.
  for (const x of [doorL - POST / 2, doorR + POST / 2]) frame.box(POST, eaveH, POST, COLORS.iron, x, fy + eaveH / 2, z0);
  frame.box(DOOR_W + POST * 2, POST, POST, COLORS.iron, dx, fy + DOOR_H + POST / 2, z0);
  // Rails: on top of the plinth, mid height and at the eave, all round (the south ones broken by the door).
  for (const y of [fy + PLINTH_H + 0.04, fy + 1.6, eaveY]) {
    const isEave = y === eaveY;
    if (isEave) {
      frame.box(x1 - x0 + POST, POST, POST, COLORS.iron, (x0 + x1) / 2, y, z0);
    } else {
      frame.box(doorL - POST - x0, POST, POST, COLORS.iron, (x0 + doorL - POST) / 2, y, z0);
      frame.box(x1 - doorR - POST, POST, POST, COLORS.iron, (doorR + POST + x1) / 2, y, z0);
    }
    frame.box(x1 - x0 + POST, POST, POST, COLORS.iron, (x0 + x1) / 2, y, z1);
    frame.box(POST, POST, z1 - z0, COLORS.iron, x0, y, cz);
    frame.box(POST, POST, z1 - z0, COLORS.iron, x1, y, cz);
  }
  // Ridge with finials, gutters along both eaves, corner posts up the gables.
  frame.box(x1 - x0 + 0.2, 0.12, 0.14, COLORS.ironDark, (x0 + x1) / 2, ridgeY + 0.04, cz);
  for (const x of [x0 - 0.1, x1 + 0.1]) frame.sphere(0.09, COLORS.ironDark, x, ridgeY + 0.16, cz, 8);
  for (const z of [z0 - 0.08, z1 + 0.08]) frame.box(x1 - x0 + 0.3, 0.08, 0.12, COLORS.ironDark, (x0 + x1) / 2, eaveY - 0.02, z);
  for (const x of [x0, x1]) {
    for (const s of [-1, 1]) {
      frame.box(POST, POST, slopeLen, COLORS.iron, x, (eaveY + ridgeY) / 2 + 0.03, cz + (s * halfD) / 2, 0, s * pitch);
    }
  }
  const frameMesh = frame.build('raingarden-greenhouse-frame', 0x1e2623);
  group.add(frameMesh);

  // ==========================================================================
  // Glass: walls above the plinth, the transom over the door, gables, roof slopes
  // ==========================================================================
  const glass: THREE.BufferGeometry[] = [];
  const gh = eaveH - PLINTH_H;
  const gy = fy + PLINTH_H + gh / 2;
  const T = 0.02;
  glass.push(pane(doorL - x0, gh, T, (x0 + doorL) / 2, gy, z0));
  glass.push(pane(x1 - doorR, gh, T, (doorR + x1) / 2, gy, z0));
  glass.push(pane(DOOR_W, eaveH - DOOR_H, T, dx, fy + (DOOR_H + eaveH) / 2, z0));
  glass.push(pane(x1 - x0, gh, T, (x0 + x1) / 2, gy, z1));
  glass.push(pane(T, gh, z1 - z0, x0, gy, cz));
  glass.push(pane(T, gh, z1 - z0, x1, gy, cz));
  for (const x of [x0, x1]) glass.push(triangle([x, eaveY, z0], [x, eaveY, z1], [x, ridgeY, cz]));
  glass.push(pane(x1 - x0, T, slopeLen, (x0 + x1) / 2, (eaveY + ridgeY) / 2, z0 + halfD / 2, -pitch));
  glass.push(pane(x1 - x0, T, slopeLen, (x0 + x1) / 2, (eaveY + ridgeY) / 2, z1 - halfD / 2, pitch));
  const glassGeo = mergeGeometries(glass.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  for (const g of glass) g.dispose();
  if (!glassGeo) throw new Error('raingarden: failed to merge the greenhouse glass');
  const glassMat = createPaintedMaterial({ color: GLASS_COLOR, side: THREE.DoubleSide });
  glassMat.transparent = true;
  glassMat.opacity = GLASS_OPACITY;
  glassMat.depthWrite = false;
  const glassMesh = new THREE.Mesh(glassGeo, glassMat);
  glassMesh.name = 'raingarden-greenhouse-glass';
  glassMesh.castShadow = false;
  glassMesh.receiveShadow = false;
  glassMesh.renderOrder = 1;
  group.add(glassMesh);

  // Colliders: walls up past the eave (split at the doorway, a lintel over it) and the two roof slopes.
  const wt = 0.12;
  const wallTop = fy + eaveH + 0.3;
  addBox(x0 - wt, doorL, fy - 0.5, wallTop, z0 - wt, z0 + wt);
  addBox(doorR, x1 + wt, fy - 0.5, wallTop, z0 - wt, z0 + wt);
  addBox(doorL, doorR, fy + DOOR_H, wallTop, z0 - wt, z0 + wt);
  addBox(x0 - wt, x1 + wt, fy - 0.5, wallTop, z1 - wt, z1 + wt);
  addBox(x0 - wt, x0 + wt, fy - 0.5, wallTop, z0, z1);
  addBox(x1 - wt, x1 + wt, fy - 0.5, wallTop, z0, z1);
  for (const s of [-1, 1]) {
    colliders.push({
      center: [(x0 + x1) / 2, (eaveY + ridgeY) / 2 + 0.05, cz + (s * halfD) / 2],
      size: [x1 - x0 + 0.3, 0.12, slopeLen + 0.2],
      tiltX: s * pitch,
    });
  }

  // ==========================================================================
  // The door: a hinged iron-and-glass leaf, hinge on the west jamb, swinging inward
  // ==========================================================================
  const hinge = new THREE.Group();
  hinge.name = 'raingarden-greenhouse-door';
  hinge.position.set(doorL, fy, z0);
  const leafW = DOOR_W - 0.02;
  const leafH = DOOR_H - 0.02;
  const leafFrame = new PieceCollector()
    .box(0.06, leafH, 0.05, COLORS.iron, 0.03, leafH / 2 + 0.01, 0)
    .box(0.06, leafH, 0.05, COLORS.iron, leafW - 0.03, leafH / 2 + 0.01, 0)
    .box(leafW, 0.06, 0.05, COLORS.iron, leafW / 2, leafH - 0.02, 0)
    .box(leafW, 0.36, 0.05, COLORS.iron, leafW / 2, 0.19, 0)
    .box(leafW, 0.05, 0.05, COLORS.iron, leafW / 2, 1.2, 0)
    .box(0.04, leafH - 0.4, 0.05, COLORS.iron, leafW / 2, leafH / 2 + 0.2, 0)
    .sphere(0.04, 0xb08d4a, leafW - 0.14, 1.05, -0.05, 8)
    .sphere(0.04, 0xb08d4a, leafW - 0.14, 1.05, 0.05, 8)
    .build('raingarden-greenhouse-door-frame', 0x1e2623);
  hinge.add(leafFrame);
  const doorGlassMat = createPaintedMaterial({ color: GLASS_COLOR, side: THREE.DoubleSide });
  doorGlassMat.transparent = true;
  doorGlassMat.opacity = GLASS_OPACITY;
  doorGlassMat.depthWrite = false;
  const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.1, leafH - 0.44, 0.015), doorGlassMat);
  doorGlass.name = 'raingarden-greenhouse-door-glass';
  doorGlass.position.set(leafW / 2, 0.37 + (leafH - 0.44) / 2, 0);
  doorGlass.castShadow = false;
  doorGlass.renderOrder = 1;
  hinge.add(doorGlass);
  group.add(hinge);

  // Kinematic shut collider: in the doorway only while fully shut.
  const closedLocal = new THREE.Vector3(0, DOOR_H / 2, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), door.rotY);
  const shut = new DoorShut(physics, { x: dx + closedLocal.x, y: fy + closedLocal.y, z: dz + closedLocal.z }, door.rotY,
    { x: DOOR_W / 2, y: DOOR_H / 2, z: 0.08 });

  const toggle = new Toggle(INTERIOR.doorSwingTime, false);
  const player = new THREE.Vector3();
  let hasPlayer = false;
  let disposed = false;
  const threshold = { x: dx, y: fy, z: dz };
  const tooCloseToClose = (): boolean => inDoorClearance(hasPlayer ? player : null, threshold, DOOR_H);
  const apply = (): void => {
    hinge.rotation.y = -toggle.t * DOOR_SWING;
    if (!disposed) shut.sync(toggle.t <= 0, tooCloseToClose());
  };
  const doorItem: Interactable = {
    object: hinge,
    prompt: () => (toggle.open ? (tooCloseToClose() ? null : '关上温室门') : '推开温室门'),
    interact: () => {
      if (toggle.open && tooCloseToClose()) return;
      toggle.toggle();
      apply();
    },
  };

  return {
    group,
    interactables: [doorItem],
    lights: [],
    colliders,
    setPlayer(feet: THREE.Vector3Like) {
      player.set(feet.x, feet.y, feet.z);
      hasPlayer = true;
    },
    get doorOpenness() {
      return toggle.t;
    },
    update(dt: number) {
      toggle.update(dt);
      shut.bounce(toggle, tooCloseToClose());
      apply();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      shut.dispose();
      disposeObject3D(group);
    },
  };
}

/**
 * M5: Growth stage (0 unplanted, 1 sprout [day 0], 2 leafy stem [day 1-2], 3 bud [day 3-4], 4 full bloom [day 5+]).
 * Never wilts or dies, even if the player returns weeks later.
 */
export function flowerGrowthStage(plantedAt: number | null, now = Date.now()): number {
  if (plantedAt === null) return 0;
  const days = Math.max(0, (now - plantedAt) / 86_400_000);
  if (days >= 5) return 4;
  if (days >= 3) return 3;
  if (days >= 1) return 2;
  return 1;
}

/**
 * Inside the greenhouse: planting benches round the walls with rows of pots and seedlings, tropical plants in big
 * pots either side of the aisle, ferns; plus the player's own growing flower pot on the north bench (M5).
 */
export function buildGreenhousePlants(layout: RaingardenLayout): {
  group: THREE.Group;
  colliders: Box[];
  interactables: Interactable[];
} {
  const { interior, door } = layout.greenhouse;
  const [dx, fy, dz] = door.position;
  const cz = (dz + interior.max.z + 0.1) / 2;
  const doorL = dx - DOOR_W / 2;
  const doorR = dx + DOOR_W / 2;
  const colliders: Box[] = [];
  const addBox = (ax: number, bx: number, ay: number, by: number, az: number, bz: number): void => {
    colliders.push({ center: [(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2], size: [bx - ax, by - ay, bz - az] });
  };
  // ==========================================================================
  // Benches, pots, seedlings and tropical plants
  // ==========================================================================
  const plants = new PieceCollector();
  /** Small pots, seedlings and flowers on the benches: no outline (an ink line would swamp a 10 cm pot). */
  const pots = new PieceCollector();
  const benchY = fy + 0.85;
  const rng = (() => {
    let a = 977;
    return () => {
      a = (a * 16807) % 2147483647;
      return a / 2147483647;
    };
  })();
  const bench = (bx0: number, bx1: number, bz0: number, bz1: number): void => {
    const w = bx1 - bx0;
    const d = bz1 - bz0;
    const bxc = (bx0 + bx1) / 2;
    const bzc = (bz0 + bz1) / 2;
    plants.box(w, 0.06, d, COLORS.bench, bxc, benchY, bzc);
    plants.box(w, 0.04, d - 0.1, COLORS.benchDark, bxc, fy + 0.3, bzc);
    for (const lx of [bx0 + 0.06, bx1 - 0.06]) {
      for (const lz of [bz0 + 0.06, bz1 - 0.06]) plants.box(0.07, 0.85, 0.07, COLORS.benchDark, lx, fy + 0.425, lz);
    }
    // Pots in a row with seedlings or a little flowering plant.
    const along = w >= d;
    const len = along ? w : d;
    const count = Math.floor(len / 0.45);
    const centerX = (interior.min.x + interior.max.x) / 2;
    const isNorthBench = along && bz1 >= iz1 - 0.05;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const px = along ? bx0 + w * t : bxc + (rng() - 0.5) * 0.2;
      const pz = along ? bzc + (rng() - 0.5) * 0.2 : bz0 + d * t;
      if (isNorthBench && Math.abs(px - centerX) < 0.45) continue;
      const r = 0.1 + rng() * 0.05;
      pots.cyl(r, r * 0.75, r * 1.5, COLORS.pot, px, benchY + 0.03 + r * 0.75, pz, 7);
      const top = benchY + 0.03 + r * 1.5;
      if (i % 3 === 2) {
        pots.add(ico(r * 1.2), COLORS.leafLight, px, top + r, pz);
        pots.add(ico(r * 0.45), COLORS.bloom, px, top + r * 1.9, pz);
      } else {
        pots.cone(r * 0.8, r * 2.2, COLORS.seedling, px, top + r * 1.1, pz, 5);
      }
    }
    addBox(bx0, bx1, fy, benchY + 0.03, bz0, bz1);
  };
  const ix0 = interior.min.x + 0.15;
  const ix1 = interior.max.x - 0.15;
  const iz0 = interior.min.z + 0.2;
  const iz1 = interior.max.z - 0.15;
  bench(ix0, ix1, iz1 - 0.8, iz1);
  bench(ix0, ix0 + 0.8, iz0 + 1.2, iz1 - 1.1);
  bench(ix1 - 0.8, ix1, iz0 + 1.2, iz1 - 1.1);
  bench(ix0 + 0.6, doorL - 0.9, iz0, iz0 + 0.7);
  bench(doorR + 0.9, ix1 - 0.6, iz0, iz0 + 0.7);

  // Tropical plants in big pots either side of the aisle: a palm and a broad-leafed banana.
  const bigPot = (x: number, z: number): number => {
    plants.cyl(0.42, 0.32, 0.6, COLORS.potDark, x, fy + 0.3, z, 10);
    plants.cyl(0.38, 0.38, 0.03, COLORS.soil, x, fy + 0.6, z, 10);
    addBox(x - 0.42, x + 0.42, fy, fy + 0.62, z - 0.42, z + 0.42);
    return fy + 0.6;
  };
  {
    const x = interior.min.x + 3;
    const z = cz + 0.3;
    const y = bigPot(x, z);
    plants.cyl(0.07, 0.1, 2.1, COLORS.trunk, x, y + 1.05, z, 7);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      // Fronds splay outward from the crown, a little above horizontal.
      const lx = x + Math.cos(a) * 0.6;
      const lz = z + Math.sin(a) * 0.6;
      const frond = new THREE.ConeGeometry(0.18, 1.3, 4);
      frond.scale(1, 1, 0.35);
      plants.add(frond, k % 2 ? COLORS.leaf : COLORS.leafLight, lx, y + 2.1, lz, -a, 0, -(Math.PI / 2 - 0.3));
    }
  }
  {
    const x = interior.max.x - 3;
    const z = cz - 0.2;
    const y = bigPot(x, z);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.3;
      const h = 1.1 + (k % 3) * 0.25;
      plants.cyl(0.03, 0.04, h, COLORS.leafDark, x + Math.cos(a) * 0.08, y + h / 2, z + Math.sin(a) * 0.08, 5);
      const leaf = new THREE.SphereGeometry(0.5, 7, 5);
      leaf.scale(0.35, 0.08, 1);
      plants.add(leaf, k % 2 ? COLORS.leaf : COLORS.leafDark, x + Math.cos(a) * 0.45, y + h + 0.05, z + Math.sin(a) * 0.45,
        -a + Math.PI / 2, -0.5, 0);
    }
  }
  // Ferns and a monstera at the foot of the side benches.
  for (const [x, z] of [[interior.min.x + 1.3, iz0 + 0.6], [interior.max.x - 1.3, iz0 + 0.6], [dx - 2.2, iz1 - 1.2], [dx + 2.4, iz1 - 1.2]] as const) {
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const leaf = new THREE.SphereGeometry(0.3, 6, 4);
      leaf.scale(0.4, 0.1, 1);
      pots.add(leaf, k % 2 ? COLORS.leafLight : COLORS.leaf, x + Math.cos(a) * 0.22, fy + 0.25, z + Math.sin(a) * 0.22,
        -a + Math.PI / 2, -0.35, 0);
    }
  }
  const group = new THREE.Group();
  group.name = 'raingarden-greenhouse-furnishings';
  group.add(plants.build('raingarden-greenhouse-plants', 0x2a2620), pots.build('raingarden-greenhouse-pots', undefined, false));

  // M5: Player's own flower pot on the centre of the north bench — grows gently over real days, never wilts.
  const potGroup = new THREE.Group();
  potGroup.name = 'greenhouse-player-flower';
  const fx = (interior.min.x + interior.max.x) / 2;
  const fz = iz1 - 0.62;
  potGroup.position.set(fx, benchY + 0.03, fz);

  const planter = new PieceCollector()
    .cyl(0.18, 0.13, 0.24, 0xc77752, 0, 0.12, 0, 10)
    .cyl(0.195, 0.195, 0.04, 0xc77752, 0, 0.23, 0, 10)
    .cyl(0.155, 0.155, 0.03, COLORS.soil, 0, 0.235, 0, 10)
    .build('greenhouse-player-pot', 0x5c3422);
  potGroup.add(planter);

  const stageMeshes: THREE.Object3D[] = [];
  // Stage 1: tender green sprout
  stageMeshes.push(
    new PieceCollector()
      .cyl(0.012, 0.016, 0.12, COLORS.seedling, 0, 0.30, 0, 6)
      .sphere(0.04, COLORS.leafLight, -0.03, 0.35, 0, 6)
      .sphere(0.04, COLORS.leafLight, 0.03, 0.36, 0, 6)
      .build('greenhouse-flower-stage-1', undefined, false),
  );
  // Stage 2: leafy stem
  stageMeshes.push(
    new PieceCollector()
      .cyl(0.015, 0.02, 0.28, COLORS.leaf, 0, 0.38, 0, 6)
      .sphere(0.065, COLORS.leafLight, -0.06, 0.40, 0.02, 7)
      .sphere(0.065, COLORS.leafLight, 0.06, 0.45, -0.02, 7)
      .sphere(0.055, COLORS.leaf, 0, 0.52, 0.03, 7)
      .build('greenhouse-flower-stage-2', undefined, false),
  );
  // Stage 3: rising bud
  stageMeshes.push(
    new PieceCollector()
      .cyl(0.016, 0.022, 0.38, COLORS.leaf, 0, 0.43, 0, 6)
      .sphere(0.07, COLORS.leafLight, -0.07, 0.44, 0, 7)
      .sphere(0.07, COLORS.leafLight, 0.07, 0.48, 0, 7)
      .cone(0.055, 0.11, 0xe88ba0, 0, 0.65, 0, 7)
      .build('greenhouse-flower-stage-3', undefined, false),
  );
  // Stage 4: full luminous watercolour bloom
  stageMeshes.push(
    new PieceCollector()
      .cyl(0.018, 0.024, 0.44, COLORS.leaf, 0, 0.46, 0, 6)
      .sphere(0.075, COLORS.leafLight, -0.08, 0.46, 0.02, 7)
      .sphere(0.075, COLORS.leafLight, 0.08, 0.50, -0.02, 7)
      .sphere(0.095, 0xf29cb0, 0.06, 0.70, 0, 8)
      .sphere(0.095, 0xf29cb0, -0.06, 0.70, 0, 8)
      .sphere(0.095, 0xf5b0c0, 0, 0.70, 0.06, 8)
      .sphere(0.095, 0xf5b0c0, 0, 0.70, -0.06, 8)
      .sphere(0.06, 0xf7da72, 0, 0.72, 0, 8)
      .build('greenhouse-flower-stage-4', undefined, false),
  );
  for (const m of stageMeshes) potGroup.add(m);
  group.add(potGroup);

  let plantedAt = loadWorldMemory().greenhouseFlowerPlantedAt;
  const syncStage = () => {
    const stage = flowerGrowthStage(plantedAt);
    stageMeshes.forEach((m, idx) => {
      m.visible = stage === idx + 1;
    });
  };
  syncStage();

  const flowerInteractable: Interactable = {
    object: potGroup,
    prompt: () => {
      const s = flowerGrowthStage(plantedAt);
      if (s === 0) return '种下一颗花种';
      if (s < 4) return '看看小花';
      return '闻一闻花香';
    },
    interact: () => {
      if (plantedAt === null) {
        plantedAt = Date.now();
        patchWorldMemory({ greenhouseFlowerPlantedAt: plantedAt });
        syncStage();
      } else {
        potGroup.rotation.y += 0.35;
      }
    },
  };

  return { group, colliders, interactables: [flowerInteractable] };
}
