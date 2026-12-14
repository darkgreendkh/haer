import { CASTLE } from '../../../config';
import { mulberry32 } from '../../../core/random';

/**
 * Castle blueprint: a seeded list of primitive parts (pure data, no three objects).
 *
 * Hull-local frame: origin at the centre of the hull bottom, y up, front (door, porch) toward -Z, left = -X.
 * Shapes and sizes:
 * - box: size = [x, y, z] extents, turned by rotationY about its centre.
 * - cylinder: standing on Y with an elliptical X/Z cross-section of size[0] x size[2], height size[1].
 *   Exception: a 'pipe' cylinder with size[0] !== size[2] lies along its local X axis (length size[0],
 *   diameter size[1] = size[2]). 'hull' cylinders are drawn as bellied barrels (see model.ts).
 * - cone: standing on Y, base size[0] x size[2], height size[1].
 * - prism: gable roof; triangular cross-section in local Y/Z (base size[2], apex height size[1]), ridge along
 *   local X (length size[0]).
 * position is always the centre of the part's axis-aligned (pre-rotation) bounding box.
 */
export type PartKind = 'hull' | 'house' | 'roof' | 'tower' | 'spire' | 'chimney' | 'pipe' | 'balcony' | 'window' | 'porch' | 'door' | 'railing';
export interface Part {
  kind: PartKind; shape: 'box' | 'cylinder' | 'cone' | 'prism';
  position: [number, number, number]; size: [number, number, number]; rotationY: number; color: number;
}
export interface Blueprint {
  parts: Part[]; chimneyTops: Array<[number, number, number]>;
  door: [number, number, number]; porchFloorY: number; bounds: { min: [number, number, number]; max: [number, number, number] };
}

/** Hull: bellied barrel (CASTLE.hullWidth x hullLength x hullHeight); buildings stand on the deck at HULL_H. */
const HULL_W = CASTLE.hullWidth;
const HULL_L = CASTLE.hullLength;
const HULL_H = CASTLE.hullHeight;
/** Usable deck: superellipse half-axes and exponent (a little inside the hull rim). */
const DECK_A = HULL_W / 2 - 0.6;
const DECK_B = HULL_L / 2 - 0.7;
const DECK_EXP = 2.6;
/** Highest point allowed above the hull bottom. */
const MAX_TOP = 17.6;

const PORCH_W = CASTLE.porchWidth;
const PORCH_D = CASTLE.porchDepth;
const PORCH_THICK = 0.3;
const RAIL_H = 1.0;
/** Entry bay: a flat-fronted block on the hull's bow that carries the door. */
const BAY_W = 3.4;
const BAY_FRONT_Z = -HULL_L / 2 - 0.2;
const BAY_BACK_Z = -HULL_L / 2 + 2;
const BAY_TOP = 3.2;
const DOOR_W = 1.2;
const DOOR_H = 2.2;
const DOOR_T = 0.12;

const WIN_W = 0.62;
const WIN_H = 0.9;
const WIN_T = 0.08;
/** Tower windows are narrower and set into the wall, so flat frames hug the curved (faceted) surface. */
const TOWER_WIN_W = 0.5;
const TOWER_WIN_OFFSET = 0.02;
/** "Eye pair" guard: windows facing within EYE_FACING rad, within EYE_DY m in height and EYE_DIST m apart. */
export const EYE_FACING = 0.6;
export const EYE_DY = 0.45;
export const EYE_DIST = 3.2;
/** Bow-facing (normal z below -0.7) windows whose x positions mirror within this about x = 0 also count as a pair. */
export const EYE_MIRROR_X = 1.5;
/** True for a part yaw whose local +Z (a window's outward normal) points at the bow (-Z). */
export function bowFacing(rotY: number): boolean {
  return Math.cos(rotY) < -0.7;
}

export const PALETTE = {
  hullWood: 0x8a5a3a,
  deckWood: 0xb08a5e,
  copper: 0xb8733d,
  brass: 0xc9a24a,
  iron: 0x55504c,
  doorWood: 0x5b3a26,
  brick: 0xa45a40,
  verdigris: 0x6fa597,
  window: 0xffc27a,
  walls: [0xf1e3c6, 0xe8c89a, 0xcfd9c0, 0xe2bfa6, 0xc9d6e3, 0xeed9a8, 0xd8c7dd],
  roofs: [0xb5563f, 0x4f7a8c, 0x5f8f6a, 0xc98a3a, 0x8a4f6a, 0x6a6f9e, 0x9e5f3a],
  towers: [0xe9dcc0, 0xd7b58a, 0xbfcfc4],
  spires: [0x4f7a8c, 0x6fa597, 0xb5563f, 0x6a6f9e],
};

type Vec3 = [number, number, number];

/** Rotation about +Y by theta, as three.js applies it (local +X -> (cos, 0, -sin), local +Z -> (sin, 0, cos)). */
function rotXZ(x: number, z: number, theta: number): [number, number] {
  const c = Math.cos(theta), s = Math.sin(theta);
  return [x * c + z * s, -x * s + z * c];
}

function onDeck(x: number, z: number): boolean {
  return (Math.abs(x) / DECK_A) ** DECK_EXP + (Math.abs(z) / DECK_B) ** DECK_EXP <= 1;
}

/** A solid volume used to keep windows, pipes and balconies off buried faces. */
interface Solid { cx: number; cz: number; y0: number; y1: number; hx: number; hz: number; rot: number; cyl: boolean }

function inside(s: Solid, x: number, y: number, z: number, m: number): boolean {
  if (y < s.y0 - m || y > s.y1 + m) return false;
  const dx = x - s.cx, dz = z - s.cz;
  if (s.cyl) return Math.hypot(dx, dz) <= s.hx + m;
  const [lx, lz] = rotXZ(dx, dz, -s.rot);
  return Math.abs(lx) <= s.hx + m && Math.abs(lz) <= s.hz + m;
}

interface House {
  cx: number; cz: number; base: number; w: number; h: number; d: number; rot: number;
  pitched: boolean; roofH: number; ridgeAlongX: boolean;
  /** Face index (0 +Z, 1 +X, 2 -Z, 3 -X in house space) carrying a balcony; it gets no other windows. */
  balconyFace?: number;
}
interface Tower { cx: number; cz: number; base: number; r: number; h: number; spireH: number }

/** Ground-tier slots on the deck (x, z). Corners may take towers; the centre slot always takes a house. */
const SLOTS: Array<[number, number]> = [
  [-3.9, -5.0], [0.2, -5.4], [4.0, -4.8],
  [-4.2, 0.3], [0, 0.2], [4.2, 0.6],
  [-3.8, 5.1], [0.3, 5.5], [4.0, 5.0],
];
const CENTRE_SLOT = 4;
/** Slots a tower may take; the first pick comes from the back slots so the tallest tower stands aft. */
const TOWER_BACK = [6, 8];
const TOWER_OTHER = [0, 2, 3, 5];

/** Index in Blueprint.parts of the hull barrel (always added first; other 'hull' cylinders are hip sockets). */
export const BARREL_PART = 0;

export function createBlueprint(seed: number): Blueprint {
  const rand = mulberry32(seed);
  const rr = (a: number, b: number) => a + (b - a) * rand();
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
  const parts: Part[] = [];
  const chimneyTops: Vec3[] = [];
  const solids: Solid[] = [];
  const add = (kind: PartKind, shape: Part['shape'], position: Vec3, size: Vec3, color: number, rotationY = 0) =>
    parts.push({ kind, shape, position, size, rotationY, color });

  // ---- Hull: barrel body, hip sockets with brackets, entry bay, door, porch and railings. ----
  // The barrel must stay parts[BARREL_PART].
  add('hull', 'cylinder', [0, HULL_H / 2, 0], [HULL_W, HULL_H, HULL_L], PALETTE.hullWood);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const hx = sx * CASTLE.hipX, hz = sz * CASTLE.hipZ;
    add('hull', 'cylinder', [hx, 0.35, hz], [1.9, 1.5, 1.9], PALETTE.copper);
    // Bracket from the hull belly out to the socket, along the diagonal.
    const theta = Math.atan2(-hz, hx);
    add('hull', 'box', [hx * 0.82, 0.85, hz * 0.82], [2.6, 0.7, 1.1], PALETTE.iron, theta);
  }
  const bayD = BAY_BACK_Z - BAY_FRONT_Z;
  const bayBottom = -PORCH_THICK;
  add('hull', 'box', [0, (BAY_TOP + bayBottom) / 2, (BAY_FRONT_Z + BAY_BACK_Z) / 2], [BAY_W, BAY_TOP - bayBottom, bayD], PALETTE.hullWood);
  // Door hood: a small lean-to roof over the door.
  add('roof', 'prism', [0, BAY_TOP + 0.35, BAY_FRONT_Z - 0.1], [BAY_W + 0.5, 0.7, 1.4], pick(PALETTE.roofs));
  const doorZ = BAY_FRONT_Z - DOOR_T / 2;
  const door: Vec3 = [0, DOOR_H / 2, doorZ];
  add('door', 'box', door, [DOOR_W, DOOR_H, DOOR_T], PALETTE.doorWood);
  // Brass door frame.
  for (const sx of [-1, 1]) add('hull', 'box', [sx * (DOOR_W / 2 + 0.1), (DOOR_H + 0.2) / 2, doorZ - 0.04], [0.2, DOOR_H + 0.2, 0.2], PALETTE.brass);
  add('hull', 'box', [0, DOOR_H + 0.12, doorZ - 0.04], [DOOR_W + 0.4, 0.24, 0.22], PALETTE.brass);

  const porchFloorY = 0;
  const porchCZ = BAY_FRONT_Z - PORCH_D / 2;
  const porchFrontZ = BAY_FRONT_Z - PORCH_D;
  add('porch', 'box', [0, porchFloorY - PORCH_THICK / 2, porchCZ], [PORCH_W, PORCH_THICK, PORCH_D], PALETTE.deckWood);
  // Iron beams under the porch, tied back into the bay.
  for (const sx of [-1, 1]) add('hull', 'box', [sx * 1.9, -PORCH_THICK - 0.2, porchCZ + 0.6], [0.3, 0.4, PORCH_D + 1.2], PALETTE.iron);
  // Side railings (posts, top and middle rails) and short front rails leaving a gap for the stairs.
  const railX = PORCH_W / 2 - 0.06;
  for (const sx of [-1, 1]) {
    for (const z of [BAY_FRONT_Z - 0.15, porchCZ, porchFrontZ + 0.08]) add('railing', 'box', [sx * railX, RAIL_H / 2, z], [0.12, RAIL_H, 0.12], PALETTE.brass);
    add('railing', 'box', [sx * railX, RAIL_H, porchCZ], [0.1, 0.1, PORCH_D], PALETTE.brass);
    add('railing', 'box', [sx * railX, RAIL_H / 2, porchCZ], [0.06, 0.06, PORCH_D], PALETTE.brass);
    const gap = CASTLE.stairWidth / 2 + 0.1;
    const len = railX - gap;
    add('railing', 'box', [sx * (gap + len / 2), RAIL_H, porchFrontZ + 0.08], [len, 0.1, 0.1], PALETTE.brass);
    add('railing', 'box', [sx * (gap + 0.06), RAIL_H / 2, porchFrontZ + 0.08], [0.12, RAIL_H, 0.12], PALETTE.brass);
  }

  // ---- Layout: towers in some corner slots, houses in the rest, a few stacked a storey higher. ----
  const towerCount = 2 + (rand() < 0.5 ? 1 : 0);
  const towerSlots = [pick(TOWER_BACK)];
  const others = TOWER_OTHER.slice();
  while (towerSlots.length < towerCount) towerSlots.push(others.splice(Math.floor(rand() * others.length), 1)[0]);
  const free = SLOTS.map((_, i) => i).filter((i) => !towerSlots.includes(i));
  // One non-centre slot may stay open for a smokestack.
  let stackSlot = -1;
  if (rand() < 0.5) {
    const cand = free.filter((i) => i !== CENTRE_SLOT);
    stackSlot = cand[Math.floor(rand() * cand.length)];
  }

  const towers: Tower[] = [];
  towerSlots.forEach((slot, k) => {
    const [sx, sz] = SLOTS[slot];
    const r = rr(1.2, 1.55);
    const h = k === 0 ? rr(7.2, 8.2) : rr(5.0, 6.8);
    const spireH = rr(2.8, 3.8);
    // Pull the tower inward until its disc is on the deck.
    let cx = sx + rr(-0.4, 0.4), cz = sz + rr(-0.4, 0.4);
    for (let t = 0; t < 12 && ![0, 1, 2, 3, 4, 5, 6, 7].every((a) => onDeck(cx + r * Math.cos(a * Math.PI / 4), cz + r * Math.sin(a * Math.PI / 4))); t++) {
      cx *= 0.93; cz *= 0.93;
    }
    towers.push({ cx, cz, base: HULL_H, r, h: Math.min(h, MAX_TOP - HULL_H - spireH - 0.6), spireH });
  });

  const houses: House[] = [];
  const ground: House[] = [];
  for (const slot of free) {
    if (slot === stackSlot) continue;
    const [sx, sz] = SLOTS[slot];
    const front = sz < -2;
    let w = rr(3.0, 4.2), d = rr(3.0, 4.0);
    if (slot === CENTRE_SLOT) { w = rr(4.2, 4.8); d = rr(4.4, 5.0); }
    const h = front ? rr(2.6, 3.0) : rr(2.9, 3.6);
    const rot = rand() < 0.2 ? Math.PI / 2 + rr(-0.12, 0.12) : rr(-0.15, 0.15);
    let cx = sx + rr(-0.5, 0.5), cz = sz + rr(-0.5, 0.5);
    const fits = () => [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([a, b]) => {
      const [x, z] = rotXZ(a * w / 2, b * d / 2, rot);
      return onDeck(cx + x, cz + z);
    });
    for (let t = 0; t < 16 && !fits(); t++) {
      w = Math.max(2.4, w * 0.95); d = Math.max(2.4, d * 0.95); cx *= 0.96; cz *= 0.96;
    }
    const house: House = { cx, cz, base: HULL_H, w, h, d, rot, pitched: true, roofH: 0, ridgeAlongX: rand() < 0.5 };
    ground.push(house);
    houses.push(house);
  }
  // Upper storeys: always on the centre house, plus one or two others (not the front row, to keep the bow open).
  const upperCount = 2 + (rand() < 0.5 ? 1 : 0);
  const centre = ground.find((g) => Math.hypot(g.cx, g.cz) < 2)!;
  const stackable = ground.filter((g) => g !== centre && g.cz > -2.5);
  const stackOn = [centre];
  while (stackOn.length < upperCount && stackable.length) stackOn.push(stackable.splice(Math.floor(rand() * stackable.length), 1)[0]);
  for (const lower of stackOn) {
    const w = lower.w * rr(0.6, 0.78), d = lower.d * rr(0.6, 0.78);
    const [ox, oz] = rotXZ(rr(-1, 1) * (lower.w - w) / 2, rr(-1, 1) * (lower.d - d) / 2, lower.rot);
    const up: House = {
      cx: lower.cx + ox, cz: lower.cz + oz, base: lower.base + lower.h + 0.25, w, d, h: rr(2.5, 3.0),
      rot: lower.rot + (rand() < 0.3 ? Math.PI / 2 : rr(-0.12, 0.12)), pitched: true, roofH: 0, ridgeAlongX: rand() < 0.5,
    };
    lower.pitched = false;
    houses.push(up);
  }

  // ---- Emit houses and roofs. ----
  let lastWall = -1;
  for (const hs of houses) {
    let wi = Math.floor(rand() * PALETTE.walls.length);
    if (wi === lastWall) wi = (wi + 1) % PALETTE.walls.length;
    lastWall = wi;
    add('house', 'box', [hs.cx, hs.base + hs.h / 2, hs.cz], [hs.w, hs.h, hs.d], PALETTE.walls[wi], hs.rot);
    solids.push({ cx: hs.cx, cz: hs.cz, y0: hs.base, y1: hs.base + hs.h, hx: hs.w / 2, hz: hs.d / 2, rot: hs.rot, cyl: false });
    const top = hs.base + hs.h;
    if (hs.pitched) {
      const span = (hs.ridgeAlongX ? hs.d : hs.w) + 0.5;
      const len = (hs.ridgeAlongX ? hs.w : hs.d) + 0.5;
      hs.roofH = Math.min(0.42 * span, MAX_TOP - top);
      add('roof', 'prism', [hs.cx, top + hs.roofH / 2, hs.cz], [len, hs.roofH, span], pick(PALETTE.roofs),
        hs.rot + (hs.ridgeAlongX ? 0 : Math.PI / 2));
      solids.push({ cx: hs.cx, cz: hs.cz, y0: top, y1: top + hs.roofH, hx: hs.w / 2 + 0.25, hz: hs.d / 2 + 0.25, rot: hs.rot, cyl: false });
    } else {
      add('roof', 'box', [hs.cx, top + 0.125, hs.cz], [hs.w + 0.3, 0.25, hs.d + 0.3], PALETTE.deckWood, hs.rot);
    }
  }
  for (const t of towers) {
    add('tower', 'cylinder', [t.cx, t.base + t.h / 2, t.cz], [t.r * 2, t.h, t.r * 2], pick(PALETTE.towers));
    // Overhanging ring under the spire, then the spire itself.
    add('roof', 'cylinder', [t.cx, t.base + t.h + 0.1, t.cz], [t.r * 2 + 0.5, 0.2, t.r * 2 + 0.5], PALETTE.brass);
    add('spire', 'cone', [t.cx, t.base + t.h + 0.2 + t.spireH / 2, t.cz], [t.r * 2 + 0.4, t.spireH, t.r * 2 + 0.4], pick(PALETTE.spires));
    solids.push({ cx: t.cx, cz: t.cz, y0: t.base, y1: t.base + t.h + 0.2 + t.spireH, hx: t.r, hz: t.r, rot: 0, cyl: true });
  }

  const blocked = (x: number, y: number, z: number, self?: Solid) => solids.some((s) => s !== self && inside(s, x, y, z, 0.05));

  // ---- Balconies: 1-2, on outward faces of ground houses, at window height with a window behind. ----
  const balconyWant = 1 + (rand() < 0.5 ? 1 : 0);
  let balconies = 0;
  for (const hs of ground.filter((g) => g.cz > -3 && Math.hypot(g.cx, g.cz) > 3)) {
    if (balconies >= balconyWant) break;
    for (let face = 0; face < 4; face++) {
      const faceRot = hs.rot + [0, Math.PI / 2, Math.PI, -Math.PI / 2][face];
      const [nx, nz] = rotXZ(0, 1, faceRot);
      // Outward from the deck centre only.
      if (nx * hs.cx + nz * hs.cz < 0.6 * Math.hypot(hs.cx, hs.cz)) continue;
      const half = face % 2 === 0 ? hs.d / 2 : hs.w / 2;
      const bw = Math.min(2.0, (face % 2 === 0 ? hs.w : hs.d) - 0.6), bd = 1.0;
      const floorY = hs.base + hs.h * 0.36 + 0.4;
      const cx = hs.cx + nx * (half + bd / 2), cz = hs.cz + nz * (half + bd / 2);
      // The balcony and the air 1.5 m beyond it must be clear of other buildings.
      if ([0, 0.6, 1.5].some((k) => blocked(cx + nx * k, floorY + 0.5, cz + nz * k))) continue;
      add('balcony', 'box', [cx, floorY - 0.09, cz], [bw, 0.18, bd], PALETTE.deckWood, faceRot);
      // Brackets under the floor.
      for (const s of [-1, 1]) {
        const [bx, bz] = rotXZ(s * (bw / 2 - 0.2), 0, faceRot);
        add('balcony', 'box', [cx + bx, floorY - 0.38, cz + bz], [0.14, 0.4, bd - 0.1], PALETTE.iron, faceRot);
      }
      // Railing: front rail, two side rails, and posts.
      const [fx, fz] = [cx + nx * (bd / 2 - 0.05), cz + nz * (bd / 2 - 0.05)];
      add('railing', 'box', [fx, floorY + 0.85, fz], [bw, 0.08, 0.08], PALETTE.brass, faceRot);
      for (const s of [-1, 1]) {
        const [sx2, sz2] = rotXZ(s * (bw / 2 - 0.04), 0, faceRot);
        add('railing', 'box', [cx + sx2, floorY + 0.85, cz + sz2], [0.08, 0.08, bd], PALETTE.brass, faceRot);
        add('railing', 'box', [fx + sx2, floorY + 0.43, fz + sz2], [0.08, 0.86, 0.08], PALETTE.brass, faceRot);
      }
      add('railing', 'box', [fx, floorY + 0.43, fz], [0.08, 0.86, 0.08], PALETTE.brass, faceRot);
      // Glazed balcony door behind it (a tall window).
      const off = half + WIN_T / 2 - 0.01;
      parts.push({ kind: 'window', shape: 'box', position: [hs.cx + nx * off, floorY + 0.85, hs.cz + nz * off],
        size: [0.8, 1.6, WIN_T], rotationY: faceRot, color: PALETTE.window });
      solids.push({ cx, cz, y0: floorY - 0.6, y1: floorY + 0.9, hx: bw / 2, hz: bd / 2, rot: faceRot, cyl: false });
      hs.balconyFace = face;
      balconies++;
      break;
    }
  }

  // ---- Windows: 1-4 per building, never two side by side at the same height on one face (no "eyes"). ----
  const addWindow = (x: number, y: number, z: number, rotY: number, width = WIN_W) =>
    add('window', 'box', [x, y, z], [width, WIN_H, WIN_T], PALETTE.window, rotY);
  // Two windows facing the same way at the same height a few metres apart read as a pair of eyes: refuse them,
  // across buildings too (the balcony door included). Bow-facing windows mirrored about x = 0 at the same height
  // would frame the centred door like eyes over a mouth, however far apart they are: refuse those too.
  const pairsWithExisting = (x: number, y: number, z: number, rotY: number) => parts.some((q) => q.kind === 'window'
    && Math.abs(q.position[1] - y) < EYE_DY
    && ((Math.abs(Math.atan2(Math.sin(q.rotationY - rotY), Math.cos(q.rotationY - rotY))) < EYE_FACING
      && Math.hypot(q.position[0] - x, q.position[2] - z) < EYE_DIST)
      || (bowFacing(q.rotationY) && bowFacing(rotY) && Math.abs(q.position[0] + x) < EYE_MIRROR_X)));
  for (const hs of houses) {
    const self = solids.find((s) => s.cx === hs.cx && s.cz === hs.cz && s.y0 === hs.base)!;
    const rows = hs.h >= 2.9 ? [0.36, 0.7] : [0.52];
    const want = 1 + Math.floor(rand() * 4);
    const used = new Set<string>();
    let placed = 0;
    for (let tries = 0; tries < 24 && placed < want; tries++) {
      const face = Math.floor(rand() * 4);
      const row = Math.floor(rand() * rows.length);
      if (used.has(`${face}:${row}`) || face === hs.balconyFace) continue;
      const faceLen = face % 2 === 0 ? hs.w : hs.d;
      const halfDepth = face % 2 === 0 ? hs.d / 2 : hs.w / 2;
      const u = rr(-1, 1) * Math.max(0, faceLen / 2 - 0.65);
      const faceRot = [0, Math.PI / 2, Math.PI, -Math.PI / 2][face];
      const [nx, nz] = rotXZ(0, 1, hs.rot + faceRot);
      const [ux, uz] = rotXZ(u, 0, hs.rot + faceRot);
      const off = halfDepth + WIN_T / 2 - 0.01;
      const x = hs.cx + ux + nx * off, z = hs.cz + uz + nz * off;
      const y = hs.base + hs.h * rows[row];
      // Keep the face clear in front of the window, and skip a face whose window would be the first thing
      // above the door (the bow faces stay window-free over the porch).
      if (blocked(x + nx * 0.45, y, z + nz * 0.45, self) || pairsWithExisting(x, y, z, hs.rot + faceRot)) continue;
      if (nz < -0.7 && Math.abs(x) < 2.2 && hs.base === HULL_H) continue;
      used.add(`${face}:${row}`);
      addWindow(x, y, z, hs.rot + faceRot);
      placed++;
    }
    if (placed === 0) {
      // Fallback: the face pointing most outward from the deck centre.
      const faceRot = Math.atan2(hs.cx, hs.cz || 1e-6);
      const [nx, nz] = [Math.sin(faceRot), Math.cos(faceRot)];
      const off = Math.min(hs.w, hs.d) / 2 + WIN_T / 2 - 0.01;
      addWindow(hs.cx + nx * off, hs.base + hs.h * 0.52, hs.cz + nz * off, faceRot);
    }
  }
  for (const t of towers) {
    const self = solids.find((s) => s.cyl && s.cx === t.cx && s.cz === t.cz)!;
    const rows = [0.3, 0.55, 0.8];
    const want = 1 + Math.floor(rand() * 4);
    const placedAt: Array<{ a: number; row: number }> = [];
    for (let tries = 0; tries < 24 && placedAt.length < want; tries++) {
      const a = rand() * Math.PI * 2;
      const row = Math.floor(rand() * rows.length);
      if (placedAt.some((p) => p.row === row && Math.abs(Math.atan2(Math.sin(a - p.a), Math.cos(a - p.a))) < (150 * Math.PI) / 180)) continue;
      const off = t.r + TOWER_WIN_OFFSET;
      const x = t.cx + Math.sin(a) * off, z = t.cz + Math.cos(a) * off;
      const y = t.base + t.h * rows[row];
      if (blocked(t.cx + Math.sin(a) * (t.r + 0.5), y, t.cz + Math.cos(a) * (t.r + 0.5), self) || pairsWithExisting(x, y, z, a)) continue;
      placedAt.push({ a, row });
      addWindow(x, y, z, a, TOWER_WIN_W);
    }
    if (placedAt.length === 0) {
      const a = Math.atan2(t.cx, t.cz);
      const off = t.r + TOWER_WIN_OFFSET;
      addWindow(t.cx + Math.sin(a) * off, t.base + t.h * 0.8, t.cz + Math.cos(a) * off, a, TOWER_WIN_W);
    }
  }

  // ---- Chimneys: an optional copper smokestack plus brick chimneys on pitched roofs (3-5 tops in all). ----
  const chimneyCount = 3 + Math.floor(rand() * 3);
  if (stackSlot >= 0) {
    const [sx, sz] = SLOTS[stackSlot];
    const h = rr(6.5, 7.5), r = 0.45;
    const x = sx * 0.9, z = sz * 0.9;
    add('chimney', 'cylinder', [x, HULL_H + h / 2, z], [r * 2, h, r * 2], PALETTE.copper);
    for (const f of [0.3, 0.65]) add('chimney', 'cylinder', [x, HULL_H + h * f, z], [r * 2 + 0.18, 0.22, r * 2 + 0.18], PALETTE.brass);
    add('chimney', 'cylinder', [x, HULL_H + h + 0.15, z], [r * 2 + 0.3, 0.3, r * 2 + 0.3], PALETTE.iron);
    chimneyTops.push([x, HULL_H + h + 0.3, z]);
    solids.push({ cx: x, cz: z, y0: HULL_H, y1: HULL_H + h + 0.3, hx: r, hz: r, rot: 0, cyl: true });
    // Feed pipe from the stack to the nearest building at low height.
    const target = [...houses.filter((hs) => hs.base === HULL_H), ...towers.map((t) => ({ cx: t.cx, cz: t.cz }))]
      .reduce((best, b) => (Math.hypot(b.cx - x, b.cz - z) < Math.hypot(best.cx - x, best.cz - z) ? b : best));
    addPipe(x, z, target.cx, target.cz, HULL_H + rr(1.3, 1.9), 0.4);
  }
  const roofed = houses.filter((hs) => hs.pitched).sort((a, b) => b.base - a.base);
  let ci = 0;
  while (chimneyTops.length < chimneyCount && ci < roofed.length * 2) {
    const hs = roofed[ci % roofed.length];
    ci++;
    const lx = (ci > roofed.length ? -1 : 1) * (rand() < 0.5 ? 1 : -1) * (hs.w / 2 - 0.55);
    const lz = rr(-0.3, 0.3) * hs.d;
    const [ox, oz] = rotXZ(lx, lz, hs.rot);
    const x = hs.cx + ox, z = hs.cz + oz;
    const top = hs.base + hs.h;
    const ch = Math.min(hs.roofH + rr(0.9, 1.5), MAX_TOP - top);
    add('chimney', 'box', [x, top - 0.2 + ch / 2, z], [0.6, ch, 0.6], PALETTE.brick, hs.rot);
    add('chimney', 'box', [x, top - 0.2 + ch + 0.09, z], [0.8, 0.18, 0.8], PALETTE.iron, hs.rot);
    chimneyTops.push([x, top - 0.2 + ch + 0.18, z]);
  }

  // ---- Pipes between neighbouring buildings (ends buried inside them), with a collar at mid-span. ----
  function addPipe(x0: number, z0: number, x1: number, z1: number, y: number, dia: number): void {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.5) return;
    const theta = Math.atan2(-(z1 - z0), x1 - x0);
    add('pipe', 'cylinder', [(x0 + x1) / 2, y, (z0 + z1) / 2], [len, dia, dia], PALETTE.copper, theta);
    add('pipe', 'cylinder', [(x0 + x1) / 2, y, (z0 + z1) / 2], [0.3, dia + 0.2, dia + 0.2], PALETTE.brass, theta);
  }
  type Body = { cx: number; cz: number; y0: number; y1: number };
  const bodies: Body[] = [
    ...houses.map((hs) => ({ cx: hs.cx, cz: hs.cz, y0: hs.base, y1: hs.base + hs.h })),
    ...towers.map((t) => ({ cx: t.cx, cz: t.cz, y0: t.base, y1: t.base + t.h })),
  ];
  const pairs: Array<[Body, Body]> = [];
  for (let a = 0; a < bodies.length; a++) for (let b = a + 1; b < bodies.length; b++) {
    const dist = Math.hypot(bodies[a].cx - bodies[b].cx, bodies[a].cz - bodies[b].cz);
    const lo = Math.max(bodies[a].y0, bodies[b].y0) + 0.6, hi = Math.min(bodies[a].y1, bodies[b].y1) - 0.5;
    if (dist > 3 && dist < 6.5 && hi > lo) pairs.push([bodies[a], bodies[b]]);
  }
  const pipeCount = Math.min(pairs.length, 3 + Math.floor(rand() * 2));
  for (let k = 0; k < pipeCount; k++) {
    const [a, b] = pairs.splice(Math.floor(rand() * pairs.length), 1)[0];
    const lo = Math.max(a.y0, b.y0) + 0.6, hi = Math.min(a.y1, b.y1) - 0.5;
    addPipe(a.cx, a.cz, b.cx, b.cz, rr(lo, hi), rr(0.26, 0.38));
  }
  // Downpipes: a vertical pipe from the eaves to the deck on an outward face of a ground house.
  let downpipes = 0;
  for (const hs of ground) {
    if (downpipes >= 2) break;
    const faceRot = hs.rot + (Math.abs(hs.cx) > Math.abs(hs.cz) * 0.8 ? (hs.cx > 0 ? Math.PI / 2 : -Math.PI / 2) : (hs.cz > 0 ? 0 : Math.PI));
    const [nx, nz] = rotXZ(0, 1, faceRot);
    const along = Math.abs(Math.cos(faceRot - hs.rot)) > 0.5 ? hs.w : hs.d;
    const depth = Math.abs(Math.cos(faceRot - hs.rot)) > 0.5 ? hs.d : hs.w;
    const [ux, uz] = rotXZ(along / 2 - 0.35, 0, faceRot);
    const x = hs.cx + ux + nx * (depth / 2 + 0.17), z = hs.cz + uz + nz * (depth / 2 + 0.17);
    if (!onDeck(x, z) || blocked(x, hs.base + 1, z)) continue;
    const top = hs.base + hs.h - 0.15;
    add('pipe', 'cylinder', [x, (HULL_H + top) / 2, z], [0.24, top - HULL_H, 0.24], PALETTE.copper);
    add('pipe', 'cylinder', [x, top, z], [0.36, 0.18, 0.36], PALETTE.brass);
    downpipes++;
  }

  // ---- Bounds over every part's rotated box. ----
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const c = Math.abs(Math.cos(p.rotationY)), s = Math.abs(Math.sin(p.rotationY));
    const ex = (p.size[0] * c + p.size[2] * s) / 2, ez = (p.size[0] * s + p.size[2] * c) / 2, ey = p.size[1] / 2;
    const e: Vec3 = [ex, ey, ez];
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p.position[k] - e[k]);
      max[k] = Math.max(max[k], p.position[k] + e[k]);
    }
  }
  return { parts, chimneyTops, door, porchFloorY, bounds: { min, max } };
}
