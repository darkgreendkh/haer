import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CASTLE } from '../../../config';
import { disposeObject3D } from '../../../render/dispose';
import { addOutline } from '../../../render/outline';
import { seasonUniforms } from '../../../core/season';
import { createPaintedMaterial } from '../../../render/painted';
import { createSeasonalPaintedMaterial } from '../../../render/seasonalPainted';
import { type Blueprint, type Part, type PartKind, PALETTE } from './blueprint';
import { solveTwoBone } from './legs';

export interface CastleModel {
  /** Hull and superstructure; local origin at the centre of the hull bottom, front toward local -Z. */
  root: THREE.Group;
  /** Front door leaf hinged at its local -X edge under root; swings about local Y. */
  doorLeaf: THREE.Object3D;
  /** World-space objects (not children of root); place them with setLeg. 0 LF, 1 RF, 2 LH, 3 RH. */
  legs: Array<{ thigh: THREE.Object3D; shin: THREE.Object3D; foot: THREE.Object3D }>;
  /** Child of root, hinged at the porch front edge. */
  stairs: THREE.Group;
  /** unfold 0 = folded up vertical at the porch front, 1 = down, bottom of the flight at y = -steps * rise. */
  setStairs(steps: number, rise: number, unfold: number): void;
  setLeg(i: number, hip: THREE.Vector3, knee: THREE.Vector3, foot: THREE.Vector3): void;
  /** Meshes belonging to the castle (outlines included): root (with stairs) plus legs. */
  drawCalls(): number;
  dispose(): void;
}

const WINDOW_FRAME = 0x4a3324;
/** Hull barrel: superellipse exponent of the cross-section and plank course height. */
export const HULL_EXP = 2.6;
const HULL_COURSE = 0.5;
const HULL_SEGMENTS = 40;
/** Hull radius factor at the bottom, widest point (fraction of height) and rim tumblehome. */
const HULL_BOTTOM = 0.8;
const HULL_BELLY_AT = 0.55;
const HULL_TUMBLE = 0.05;
/** Outline base colours per merged group (darkened by the style's outlineDarken). */
const OUTLINE_HULL = 0x6a4630;
const OUTLINE_WALLS = 0x9a7d62;
const OUTLINE_ROOFS = 0x5a4a52;
const OUTLINE_METAL = 0x7a5232;
const OUTLINE_LEGS = 0x6a4a30;
const OUTLINE_STAIRS = 0x6a4630;

const LEG_BRONZE = 0xa8743f;
const LEG_IRON = 0x5c5650;
const LEG_STEEL = 0xb9b4aa;
const STAIR_WOOD = 0x9c6b46;
const STRINGER_T = 0.14;
const RIVET_RADIUS = 0.07;
const STAIR_IRON = 0x4f4a45;

/** Merge groups: which mesh each part kind joins. Windows are a separate unlit mesh. */
const GROUP_OF: Record<Exclude<PartKind, 'window'>, 'hull' | 'walls' | 'roofs' | 'metal'> = {
  hull: 'hull', porch: 'hull', door: 'hull', railing: 'metal',
  house: 'walls', tower: 'walls', balcony: 'walls',
  roof: 'roofs', spire: 'roofs',
  chimney: 'metal', pipe: 'metal',
};

function setColors(geo: THREE.BufferGeometry, color: THREE.Color): void {
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(arr, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

/** Non-indexed position + normal geometry (uv dropped) so every piece merges with every other. */
function clean(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.deleteAttribute('uv');
  if (!geo.index) return geo;
  const out = geo.toNonIndexed();
  geo.dispose();
  return out;
}

function coloured(geo: THREE.BufferGeometry, color: number | THREE.Color): THREE.BufferGeometry {
  const g = clean(geo);
  setColors(g, color instanceof THREE.Color ? color : new THREE.Color(color));
  return g;
}

/** Gable prism in a unit box: ridge along X at y = +0.5, eaves at y = -0.5, z = +-0.5. Flat-shaded, CCW outward. */
export function prismGeometry(): THREE.BufferGeometry {
  const A = [-0.5, -0.5, -0.5], B = [-0.5, -0.5, 0.5], C = [-0.5, 0.5, 0];
  const D = [0.5, -0.5, -0.5], E = [0.5, -0.5, 0.5], F = [0.5, 0.5, 0];
  const tris = [
    [A, B, C], [D, F, E], // gable ends
    [B, F, C], [B, E, F], // +Z slope
    [A, F, D], [A, C, F], // -Z slope
    [A, E, B], [A, D, E], // bottom
  ];
  const pos = new Float32Array(tris.length * 9);
  tris.forEach((t, i) => t.forEach((v, j) => pos.set(v, i * 9 + j * 3)));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Superellipse point for angle phi, half-axes a (x) and b (z). */
function superXZ(phi: number, a: number, b: number): [number, number] {
  const c = Math.cos(phi), s = Math.sin(phi);
  const e = 2 / HULL_EXP;
  return [a * Math.sign(c) * Math.abs(c) ** e, b * Math.sign(s) * Math.abs(s) ** e];
}

/** Radius factor of the hull barrel at height fraction t (0 bottom .. 1 rim). */
export function hullProfile(t: number): number {
  if (t <= HULL_BELLY_AT) return HULL_BOTTOM + (1 - HULL_BOTTOM) * Math.sin((Math.PI / 2) * (t / HULL_BELLY_AT));
  const u = (t - HULL_BELLY_AT) / (1 - HULL_BELLY_AT);
  return 1 - HULL_TUMBLE * u * u;
}

/**
 * Bellied barrel centred on the origin (size = full extents), built from plank courses: each course is its own
 * ring band with smooth normals around, so the toon ramp shades the courses as separate planks. Courses alternate
 * two wood tones; tall barrels get copper bands at the rim and about a third of the way up. Flat bottom and deck.
 */
export function barrelGeometry(size: [number, number, number], color: THREE.Color): THREE.BufferGeometry {
  const [w, h, l] = size;
  const courses = Math.max(2, Math.round(h / HULL_COURSE));
  const copper = new THREE.Color(PALETTE.copper);
  const dark = color.clone().multiplyScalar(0.84);
  const pieces: THREE.BufferGeometry[] = [];
  const ring = (t: number) => {
    const f = hullProfile(t);
    return Array.from({ length: HULL_SEGMENTS + 1 }, (_, k) => superXZ((k / HULL_SEGMENTS) * Math.PI * 2, (w / 2) * f, (l / 2) * f));
  };
  for (let c = 0; c < courses; c++) {
    const t0 = c / courses, t1 = (c + 1) / courses;
    const r0 = ring(t0), r1 = ring(t1);
    const y0 = -h / 2 + t0 * h, y1 = -h / 2 + t1 * h;
    const pos: number[] = [];
    for (let k = 0; k <= HULL_SEGMENTS; k++) pos.push(r0[k][0], y0, r0[k][1], r1[k][0], y1, r1[k][1]);
    const idx: number[] = [];
    // Winding so faces point outward (phi runs from +X toward +Z, i.e. clockwise seen from above).
    for (let k = 0; k < HULL_SEGMENTS; k++) {
      const a = k * 2, b = a + 1, cI = a + 2, d = a + 3;
      idx.push(a, b, cI, b, d, cI);
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g = g.toNonIndexed();
    const band = courses >= 6 && (c === courses - 1 || c === Math.round(courses * 0.3));
    setColors(g, band ? copper : c % 2 === 0 ? color : dark);
    pieces.push(g);
  }
  // Caps: bottom (facing down) and deck (facing up, lighter boards).
  for (const top of [false, true]) {
    const t = top ? 1 : 0, y = top ? h / 2 : -h / 2;
    const r = ring(t);
    const pos: number[] = [];
    for (let k = 0; k < HULL_SEGMENTS; k++) {
      const p = r[k], q = r[k + 1];
      if (top) pos.push(0, y, 0, q[0], y, q[1], p[0], y, p[1]);
      else pos.push(0, y, 0, p[0], y, p[1], q[0], y, q[1]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    setColors(g, top ? new THREE.Color(PALETTE.deckWood) : dark);
    pieces.push(g);
  }
  const merged = mergeGeometries(pieces, false);
  for (const g of pieces) g.dispose();
  if (!merged) throw new Error('hull merge failed');
  return merged;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);

/** Geometry for one blueprint part, in hull-local space, with vertex colours. */
export function partGeometry(p: Part): THREE.BufferGeometry {
  const color = new THREE.Color(p.color);
  let g: THREE.BufferGeometry;
  let scale: [number, number, number] = p.size;
  if (p.kind === 'hull' && p.shape === 'cylinder') {
    g = barrelGeometry(p.size, color);
    scale = [1, 1, 1];
  } else if (p.shape === 'box') {
    g = coloured(new THREE.BoxGeometry(1, 1, 1), color);
  } else if (p.shape === 'prism') {
    g = coloured(prismGeometry(), color);
  } else if (p.shape === 'cone') {
    g = coloured(new THREE.ConeGeometry(0.5, 1, 14), color);
  } else if (p.kind === 'pipe' && p.size[0] !== p.size[2]) {
    // Lying pipe: axis along local X.
    g = coloured(new THREE.CylinderGeometry(0.5, 0.5, 1, 10).rotateZ(Math.PI / 2), color);
  } else {
    const segs = Math.max(p.size[0], p.size[2]) > 1.5 ? 18 : 10;
    g = coloured(new THREE.CylinderGeometry(0.5, 0.5, 1, segs), color);
  }
  _q.setFromAxisAngle(_yAxis, p.rotationY);
  _m.compose(_p.set(...p.position), _q, _s.set(...scale));
  g.applyMatrix4(_m);
  return g;
}

/** Places a coloured piece at (x, y, z) with optional yaw, returning it for the caller's list. */
function at(geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, rotY = 0): THREE.BufferGeometry {
  const g = coloured(geo, color);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

function mergeOrThrow(pieces: THREE.BufferGeometry[], what: string): THREE.BufferGeometry {
  const g = mergeGeometries(pieces, false);
  for (const p of pieces) p.dispose();
  if (!g) throw new Error(`${what} merge failed`);
  return g;
}

/** A ring of rivet heads (8-triangle octahedra) around the Y axis at height y. */
function rivetRing(out: THREE.BufferGeometry[], radius: number, y: number, count: number, color: number): void {
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2;
    out.push(at(new THREE.OctahedronGeometry(RIVET_RADIUS), color, Math.cos(a) * radius, y, Math.sin(a) * radius));
  }
}

/**
 * One leg bone along -Y from the proximal joint (y = 0) to the distal joint (y = -length): a tapered beam with
 * collars (optionally riveted), and a hydraulic piston (barrel, rod, mounting lugs) on the local +Z side.
 */
function boneGeometry(length: number, rTop: number, rBottom: number, beamColor: number, collarColor: number,
  topBall: number, bottomBall: number, collars: number[], rivets: boolean): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  out.push(at(new THREE.CylinderGeometry(rTop, rBottom, length, 12), beamColor, 0, -length / 2, 0));
  if (topBall > 0) out.push(at(new THREE.SphereGeometry(topBall, 14, 10), PALETTE.brass, 0, 0, 0));
  if (bottomBall > 0) out.push(at(new THREE.SphereGeometry(bottomBall, 14, 10), PALETTE.brass, 0, -length, 0));
  for (const f of collars) {
    const r = rTop + (rBottom - rTop) * f + 0.08;
    out.push(at(new THREE.CylinderGeometry(r, r, 0.24, 12), collarColor, 0, -length * f, 0));
    if (rivets) rivetRing(out, r + 0.01, -length * f, 8, LEG_IRON);
  }
  // Piston: barrel on the upper half, polished rod below, lugs tying both ends to the beam.
  const off = rTop + 0.26;
  const b0 = 0.12 * length, b1 = 0.58 * length, r1 = 0.9 * length;
  out.push(at(new THREE.CylinderGeometry(0.16, 0.16, b1 - b0, 10), LEG_IRON, 0, -(b0 + b1) / 2, off));
  out.push(at(new THREE.CylinderGeometry(0.075, 0.075, r1 - b1 + 0.1, 8), LEG_STEEL, 0, -(b1 + r1) / 2, off));
  out.push(at(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 10), PALETTE.brass, 0, -b1, off));
  for (const y of [b0, r1]) out.push(at(new THREE.BoxGeometry(0.2, 0.2, off + 0.05), LEG_IRON, 0, -y, off / 2));
  return mergeOrThrow(out, 'leg bone');
}

/**
 * Collision stand-in for the foot pad below: an upright cylinder on the foot point (bottom at y = 0) covering the
 * drum (r 1.0, bronze rim 1.05) and the dome (top at 0.9 m), tall enough that the player cannot step onto it.
 */
export const FOOT_COLLIDER = { radius: 1.0, halfHeight: 0.45 } as const;

/** Round foot pad standing on y = 0 (sunk 5 cm): iron drum, bronze rim, dome, radial ribs and bolts. */
function footGeometry(): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  out.push(at(new THREE.CylinderGeometry(0.85, 1.0, 0.4, 20), LEG_IRON, 0, 0.15, 0));
  out.push(at(new THREE.CylinderGeometry(1.05, 1.05, 0.12, 20), LEG_BRONZE, 0, 0.03, 0));
  out.push(at(new THREE.SphereGeometry(0.55, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), LEG_BRONZE, 0, 0.35, 0));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    out.push(at(new THREE.BoxGeometry(0.12, 0.16, 0.4), LEG_BRONZE, Math.sin(a) * 0.68, 0.42, Math.cos(a) * 0.68, a));
  }
  rivetRing(out, 0.9, 0.36, 10, PALETTE.brass);
  return mergeOrThrow(out, 'foot');
}

/**
 * Stair flight in hinge space (hinge at the origin on the porch front edge, going out toward -Z and down):
 * tread k (1..steps) spans z in [-k, -(k-1)] * depth with its top at -(k-1) * rise; two iron stringers run under
 * the tread ends from the hinge (top at 0) to the ground (bottom at -steps * rise).
 */
function stairsGeometry(steps: number, rise: number): THREE.BufferGeometry {
  const d = CASTLE.stairDepth, w = CASTLE.stairWidth;
  const t = Math.min(0.1, rise * 0.6);
  const out: THREE.BufferGeometry[] = [];
  for (let k = 1; k <= steps; k++) {
    out.push(at(new THREE.BoxGeometry(w - 2 * STRINGER_T, t, d), STAIR_WOOD, 0, -(k - 1) * rise - t / 2, -(k - 0.5) * d));
  }
  for (const sx of [-1, 1]) out.push(coloured(stringerGeometry(steps, rise, sx * (w / 2 - STRINGER_T / 2)), STAIR_IRON));
  return mergeOrThrow(out, 'stairs');
}

/**
 * One stair stringer centred on x: a sheared box whose top edge runs from the hinge (0, 0, 0) to
 * (y = -(steps - 1) * rise, z = -steps * depth), one rise deep, so its far bottom corner is at y = -steps * rise.
 */
export function stringerGeometry(steps: number, rise: number, x: number): THREE.BufferGeometry {
  const d = CASTLE.stairDepth;
  const g = new THREE.BoxGeometry(1, 1, 1);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const u = 0.5 - pos.getZ(i); // 0 at the hinge, 1 at the far end
    const top = -u * (steps - 1) * rise;
    pos.setXYZ(i, x + pos.getX(i) * STRINGER_T, pos.getY(i) > 0 ? top : top - rise, -u * steps * d);
  }
  g.computeVertexNormals();
  return g;
}

/** Window extras merged into the walls: a dark frame behind the glass, a cross mullion in front, and a sill. */
function windowTrim(p: Part, out: THREE.BufferGeometry[]): void {
  const [w, h] = p.size;
  const local = [
    at(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.06), WINDOW_FRAME, 0, 0, -0.03),
    at(new THREE.BoxGeometry(0.05, h, 0.03), WINDOW_FRAME, 0, 0, 0.055),
    at(new THREE.BoxGeometry(w, 0.05, 0.03), WINDOW_FRAME, 0, h * 0.12, 0.055),
    at(new THREE.BoxGeometry(w + 0.3, 0.08, 0.16), WINDOW_FRAME, 0, -h / 2 - 0.1, 0.02),
  ];
  _q.setFromAxisAngle(_yAxis, p.rotationY);
  _m.compose(_p.set(...p.position), _q, _s.set(1, 1, 1));
  for (const g of local) out.push(g.applyMatrix4(_m));
}

const _a = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _n = new THREE.Vector3();
const _basis = new THREE.Matrix4();

/** Orients a bone built along -Y (length `rest`) from a to b; local X = bend-plane normal n. Stretches to fit. */
function placeBone(obj: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, n: THREE.Vector3, rest: number): void {
  _a.subVectors(b, a);
  const len = _a.length();
  if (len < 1e-6) return;
  _y.copy(_a).multiplyScalar(-1 / len);
  _x.copy(n).addScaledVector(_y, -n.dot(_y));
  if (_x.lengthSq() < 1e-10) _x.set(1, 0, 0).addScaledVector(_y, -_y.x);
  if (_x.lengthSq() < 1e-10) _x.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _x.normalize();
  _z.crossVectors(_x, _y);
  _basis.makeBasis(_x, _y, _z);
  obj.quaternion.setFromRotationMatrix(_basis);
  obj.position.copy(a);
  obj.scale.set(1, len / rest, 1);
}

export function createCastleModel(bp: Blueprint): CastleModel {
  const root = new THREE.Group();
  root.name = 'castle';
  const material = createPaintedMaterial({ vertexColors: true });
  // L6: the meadow's winter settles on the roofs too, patched in the castle's own coordinates so it walks with it.
  const roofMaterial = createSeasonalPaintedMaterial('snowcap', { vertexColors: true }, seasonUniforms, {
    localNoise: true,
    snowSlope: [0.15, 0.5],
  });

  // ---- Superstructure: four merged groups plus one unlit window mesh and a separate hinged door leaf. ----
  const groups: Record<'hull' | 'walls' | 'roofs' | 'metal', THREE.BufferGeometry[]> = { hull: [], walls: [], roofs: [], metal: [] };
  const glass: THREE.BufferGeometry[] = [];
  let doorPart: Part | null = null;
  for (const p of bp.parts) {
    if (p.kind === 'window') {
      const g = clean(new THREE.BoxGeometry(...p.size));
      _q.setFromAxisAngle(_yAxis, p.rotationY);
      _m.compose(_p.set(...p.position), _q, _s.set(1, 1, 1));
      glass.push(g.applyMatrix4(_m));
      windowTrim(p, groups.walls);
    } else if (p.kind === 'door') {
      doorPart = p;
    } else {
      groups[GROUP_OF[p.kind]].push(partGeometry(p));
    }
  }
  const outlineOf = { hull: OUTLINE_HULL, walls: OUTLINE_WALLS, roofs: OUTLINE_ROOFS, metal: OUTLINE_METAL };
  for (const key of ['hull', 'walls', 'roofs', 'metal'] as const) {
    if (groups[key].length === 0) continue;
    const mesh = new THREE.Mesh(mergeOrThrow(groups[key], key), key === 'roofs' ? roofMaterial : material);
    mesh.name = `castle-${key}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    addOutline(mesh, new THREE.Color(outlineOf[key]));
    root.add(mesh);
  }
  if (glass.length) {
    const windowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.window).multiplyScalar(CASTLE.windowGlow) });
    const windows = new THREE.Mesh(mergeOrThrow(glass, 'windows'), windowMat);
    windows.name = 'castle-windows';
    root.add(windows);
  }

  // ---- Front door leaf: hinged at its local -X edge, owns its material so InteractionSystem can highlight it. ----
  if (!doorPart) throw new Error('blueprint has no door');
  const [dw, dh, dt] = doorPart.size;
  const doorLeaf = new THREE.Group();
  doorLeaf.name = 'castle-door-leaf';
  doorLeaf.position.set(doorPart.position[0] - dw / 2, doorPart.position[1], doorPart.position[2]);
  const doorPieces = [
    at(new THREE.BoxGeometry(dw, dh, dt), doorPart.color, dw / 2, 0, 0),
    at(new THREE.SphereGeometry(0.06, 10, 8), PALETTE.brass, dw - 0.18, -0.05, -dt / 2 - 0.05),
  ];
  const doorMat = createPaintedMaterial({ vertexColors: true });
  const doorMesh = new THREE.Mesh(mergeOrThrow(doorPieces, 'door'), doorMat);
  doorMesh.name = 'castle-door-mesh';
  doorMesh.castShadow = true;
  doorMesh.receiveShadow = true;
  addOutline(doorMesh, new THREE.Color(OUTLINE_HULL));
  doorLeaf.add(doorMesh);
  root.add(doorLeaf);

  // ---- Stairs: hinged at the porch front edge, rebuilt only when steps or rise change. ----
  const porch = bp.parts.find((p) => p.kind === 'porch');
  if (!porch) throw new Error('blueprint has no porch');
  const stairs = new THREE.Group();
  stairs.name = 'castle-stairs';
  stairs.position.set(0, bp.porchFloorY, porch.position[2] - porch.size[2] / 2);
  root.add(stairs);
  const stairMesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  stairMesh.castShadow = true;
  stairMesh.receiveShadow = true;
  stairs.add(stairMesh);
  let stairOutline: THREE.Mesh | null = null;
  let builtSteps = -1, builtRise = -1, foldAngle = Math.PI / 2;

  const setStairs = (steps: number, rise: number, unfold: number): void => {
    const s = Math.max(1, Math.round(steps));
    const r = Math.max(0.01, rise);
    if (s !== builtSteps || r !== builtRise) {
      stairMesh.geometry.dispose();
      stairMesh.geometry = stairsGeometry(s, r);
      if (stairOutline) {
        stairMesh.remove(stairOutline);
        stairOutline.geometry.dispose();
        (stairOutline.material as THREE.Material).dispose();
      }
      stairOutline = addOutline(stairMesh, new THREE.Color(OUTLINE_STAIRS));
      builtSteps = s;
      builtRise = r;
      // Stringer slope below horizontal; folding by slope + 90 degrees stands the flight upright.
      foldAngle = Math.atan2((s - 1) * r, s * CASTLE.stairDepth) + Math.PI / 2;
    }
    stairs.rotation.x = (1 - THREE.MathUtils.clamp(unfold, 0, 1)) * foldAngle;
  };
  const defaultSteps = Math.ceil(CASTLE.hullBottomDocked / CASTLE.stairRiseMax);
  setStairs(defaultSteps, CASTLE.hullBottomDocked / defaultSteps, 0);

  // ---- Legs: thigh, shin and foot meshes in world space, each with its outline. ----
  const thighGeo = boneGeometry(CASTLE.thighLength, CASTLE.thighRadiusTop, CASTLE.thighRadiusBottom, LEG_BRONZE,
    PALETTE.brass, CASTLE.thighRadiusTop + 0.24, CASTLE.thighRadiusBottom + 0.22, [0.2, 0.5, 0.8], true);
  const shinGeo = boneGeometry(CASTLE.shinLength, CASTLE.shinRadiusTop, CASTLE.shinRadiusBottom, LEG_IRON,
    LEG_BRONZE, 0, 0, [0.25, 0.6, 0.92], false);
  const footGeo = footGeometry();
  const legs: CastleModel['legs'] = [];
  const normals: THREE.Vector3[] = [];
  // The four legs share their bone geometries, so they also share one outline shell (geometry and material)
  // per bone: the first mesh of each kind builds it with addOutline, the others reuse it.
  const legOutlines = new Map<THREE.BufferGeometry, THREE.Mesh>();
  const legMesh = (geo: THREE.BufferGeometry, name: string) => {
    const m = new THREE.Mesh(geo, material);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    const shared = legOutlines.get(geo);
    if (shared) {
      const o = new THREE.Mesh(shared.geometry, shared.material);
      o.name = shared.name;
      o.castShadow = false;
      o.receiveShadow = false;
      m.add(o);
    } else {
      legOutlines.set(geo, addOutline(m, new THREE.Color(OUTLINE_LEGS)));
    }
    return m;
  };
  for (let i = 0; i < 4; i++) {
    legs.push({ thigh: legMesh(thighGeo, `castle-thigh-${i}`), shin: legMesh(shinGeo, `castle-shin-${i}`), foot: legMesh(footGeo, `castle-foot-${i}`) });
    normals.push(new THREE.Vector3(0, 0, 1));
  }

  const setLeg = (i: number, hip: THREE.Vector3, knee: THREE.Vector3, foot: THREE.Vector3): void => {
    const leg = legs[i];
    _n.subVectors(knee, hip).cross(_a.subVectors(foot, knee));
    if (_n.lengthSq() > 1e-8) normals[i].copy(_n).normalize();
    placeBone(leg.thigh, hip, knee, normals[i], CASTLE.thighLength);
    placeBone(leg.shin, knee, foot, normals[i], CASTLE.shinLength);
    leg.foot.position.copy(foot);
  };

  // Default pose: standing at walking height around the origin, knees bent outward.
  {
    const hip = new THREE.Vector3(), foot = new THREE.Vector3(), knee = new THREE.Vector3(), hint = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 === 0 ? -1 : 1, sz = i < 2 ? -1 : 1;
      hip.set(sx * CASTLE.hipX, 0, sz * CASTLE.hipZ);
      foot.set(sx * CASTLE.restFootX, -CASTLE.hullBottomWalk, sz * CASTLE.restFootZ);
      solveTwoBone(hip, foot, CASTLE.thighLength, CASTLE.shinLength, hint.set(sx, CASTLE.kneeBendUp, 0), knee);
      setLeg(i, hip, knee, foot);
    }
  }

  const countMeshes = (o: THREE.Object3D) => {
    let n = 0;
    o.traverse((c) => { if ((c as THREE.Mesh).isMesh) n++; });
    return n;
  };

  return {
    root,
    doorLeaf,
    legs,
    stairs,
    setStairs,
    setLeg,
    drawCalls: () => countMeshes(root) + legs.reduce((n, l) => n + countMeshes(l.thigh) + countMeshes(l.shin) + countMeshes(l.foot), 0),
    dispose: () => {
      // The painted material, the leg geometries and the leg outline shells are shared, so they are disposed more
      // than once here; dispose() on an already-disposed geometry or material is a harmless no-op event.
      root.removeFromParent();
      disposeObject3D(root);
      for (const l of legs) for (const o of [l.thigh, l.shin, l.foot]) {
        o.removeFromParent();
        disposeObject3D(o);
      }
    },
  };
}
