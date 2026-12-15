import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CASTLE, PORTAL } from '../../config';
import { mulberry32 } from '../../core/random';
import { PieceCollector } from '../../render/meshUtil';
import type { Box } from '../interior/layout';
import { buildHeightMesh } from '../world/terrain';
import type { StarlakeLayout } from './layout';

/** Reaches past the hilltops; beyond its edge the treeline ring (radius 110) hides the empty ground. */
export const TERRAIN_SIZE = 160;
/**
 * 79 cells of about 2.03 m: cell edges avoid round coordinates such as x = 0 (the spawn line). Rapier's heightfield
 * can miss a down-ray that lies exactly on a cell edge (with 2 m cells, rays at x = 10 or just left of x = 0 missed).
 */
export const TERRAIN_SAMPLES = 80;

/** Dark navy, never black; the lake shader reflects the treeline in the same colour. */
export const TREELINE_COLOR = new THREE.Color(0x161d2c);
const TREELINE_SEGMENTS = 1024;

const PALETTE = {
  sand: 0xb3a586,
  grass: 0x6a8552,
  meadow: 0x5e8a4c,
  earth: 0x8b7a5e,
  forest: 0x4b5a3d,
  wall: 0x8a5a3c,
  wallDark: 0x5e3c28,
  roof: 0x4f5a66,
  stone: 0x77706a,
  deck: 0x7d5e42,
  pile: 0x4a3426,
  pine: 0x2f4c3d,
  pineLight: 0x3a5a47,
  leaf: 0x46653d,
  trunk: 0x4d3727,
  reed: 0x7f8f52,
  reedDark: 0x5f6e3e,
  cattail: 0x5a3b24,
  rock: 0x76716a,
};
/** Warm lamplight behind the boathouse glass: linear luminance about 1.05, softly above the 0.85 bloom threshold. */
const WINDOW_GLOW = new THREE.Color(0xffc27a).multiplyScalar(CASTLE.windowGlow);

/** Signed radial distance from the shoreline (negative in the lake). */
function shoreDist(layout: StarlakeLayout, x: number, z: number): number {
  return Math.hypot(x, z) - layout.shoreRadiusAt(Math.atan2(z, x));
}

/** Sand at the waterline, grass on the walkable ring, a lusher meadow, packed earth at the boathouse, forest floor on the hill. */
export function buildStarlakeTerrain(layout: StarlakeLayout): THREE.Mesh {
  const sand = new THREE.Color(PALETTE.sand);
  const grass = new THREE.Color(PALETTE.grass);
  const meadow = new THREE.Color(PALETTE.meadow);
  const earth = new THREE.Color(PALETTE.earth);
  const forest = new THREE.Color(PALETTE.forest);
  const col = new THREE.Color();
  const { boathouse: b, meadow: m } = layout;
  return buildHeightMesh({
    heightAt: layout.landHeightAt,
    size: TERRAIN_SIZE,
    samples: TERRAIN_SAMPLES,
    name: 'starlake-terrain',
    colorAt(x, z, _y, slope) {
      const d = shoreDist(layout, x, z);
      if (d < 2.5) return sand;
      if (slope > 0.45 || d > 18) return forest;
      if (x > b.x0 - 1.5 && x < b.x1 + 1.5 && z > b.z0 - 3 && z < b.z1 + 1) return earth;
      if (Math.hypot(x - m.center[0], z - m.center[1]) < m.radius) return meadow;
      // Soft patchiness between the two greens.
      return col.copy(grass).lerp(meadow, 0.5 + 0.5 * Math.sin(x * 0.21) * Math.cos(z * 0.17));
    },
  });
}

/** A triangular prism (gable end) of half-width hw and height h, base at y = 0, extruded `depth` along Z. */
function gablePrism(hw: number, h: number, depth: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, depth, 3);
  g.rotateX(-Math.PI / 2); // apex up, triangle in the XY plane
  g.scale(hw / (Math.sqrt(3) / 2), h / 1.5, 1);
  g.translate(0, h / 3, 0);
  return g;
}

/** The boathouse (return door alcove in its south wall, lit windows) and the jetty with its piles and low handrails. */
export function buildBoathouseAndJetty(layout: StarlakeLayout): THREE.Group {
  const group = new THREE.Group();
  group.name = 'starlake-boathouse-jetty';
  const c = new PieceCollector();
  const { x0, x1, z0, z1, floorY: fy, wallHeight: wh } = layout.boathouse;
  const doorZ = layout.returnDoor.position[2];
  const W = PORTAL.doorWidth;
  const H = PORTAL.doorHeight;
  const width = x1 - x0;
  const depth = z1 - z0;
  const cx = (x0 + x1) / 2;
  const alcoveZ = doorZ + 1.5;

  // Stone plinth (left open under the door alcove), then the walls: two side blocks, a rear block behind the
  // door alcove and a lintel block above it.
  const sideW = (width - W) / 2;
  c.box(sideW + 0.15, 1.2, depth + 0.3, PALETTE.stone, x0 + sideW / 2 - 0.075, fy - 0.48, (z0 + z1) / 2);
  c.box(sideW + 0.15, 1.2, depth + 0.3, PALETTE.stone, x1 - sideW / 2 + 0.075, fy - 0.48, (z0 + z1) / 2);
  c.box(W, 1.2, z1 + 0.15 - alcoveZ, PALETTE.stone, cx, fy - 0.48, (alcoveZ + z1 + 0.15) / 2);
  c.box(sideW, wh, depth, PALETTE.wall, x0 + sideW / 2, fy + wh / 2, (z0 + z1) / 2);
  c.box(sideW, wh, depth, PALETTE.wall, x1 - sideW / 2, fy + wh / 2, (z0 + z1) / 2);
  c.box(W, wh, z1 - alcoveZ, PALETTE.wall, cx, fy + wh / 2, (alcoveZ + z1) / 2);
  c.box(W, wh - H, alcoveZ - z0, PALETTE.wall, cx, fy + H + (wh - H) / 2, (z0 + alcoveZ) / 2);

  // Vertical battens on the south facade and corner posts.
  for (let x = x0 + 0.35; x < x1 - 0.2; x += 0.55) {
    if (Math.abs(x - cx) < W / 2 + 0.2) continue;
    c.box(0.07, wh - 0.1, 0.05, PALETTE.wallDark, x, fy + wh / 2, z0 - 0.025);
  }
  for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
    c.box(0.24, wh + 0.1, 0.24, PALETTE.wallDark, px, fy + (wh + 0.1) / 2, pz);
  }

  // Gable roof, ridge running north-south (gables face the lake and the hill).
  const pitch = 0.55;
  const over = 0.4;
  const rise = Math.tan(pitch) * (width / 2 + over);
  const slope = (width / 2 + over) / Math.cos(pitch);
  const roofTop = fy + wh;
  const apex = Math.tan(pitch) * (width / 2);
  // Each slope runs from the ridge down past the eave; its centre sits half the rise below the apex, lifted by
  // half its thickness so it rests on the gable.
  const slopeY = roofTop + apex - rise / 2 + 0.1;
  c.add(gablePrism(width / 2, apex, depth), PALETTE.wall, cx, roofTop, (z0 + z1) / 2);
  c.box(slope, 0.18, depth + 0.8, PALETTE.roof, cx - (width / 2 + over) / 2, slopeY, (z0 + z1) / 2, 0, 0, pitch);
  c.box(slope, 0.18, depth + 0.8, PALETTE.roof, cx + (width / 2 + over) / 2, slopeY, (z0 + z1) / 2, 0, 0, -pitch);
  c.box(0.26, 0.2, depth + 0.85, PALETTE.wallDark, cx, roofTop + apex + 0.15, (z0 + z1) / 2);

  // Window frames (the glowing glass is its own unlit mesh below).
  const panes: Array<[number, number, number, number, number, 'x' | 'z']> = [
    // x, y, z, w, h, facing axis
    [cx - 2.4, fy + 1.7, z0, 0.9, 0.9, 'z'],
    [cx + 2.4, fy + 1.7, z0, 0.9, 0.9, 'z'],
    [cx, fy + wh + 0.85, z0, 0.6, 0.6, 'z'],
    [x1, fy + 1.7, (z0 + z1) / 2, 0.9, 0.9, 'x'],
    [x0, fy + 1.7, (z0 + z1) / 2, 0.9, 0.9, 'x'],
  ];
  const glass: THREE.BufferGeometry[] = [];
  for (const [px, py, pz, pw, ph, axis] of panes) {
    if (axis === 'z') {
      c.box(pw + 0.2, ph + 0.2, 0.1, PALETTE.wallDark, px, py, pz - 0.05);
      c.box(pw + 0.3, 0.1, 0.22, PALETTE.wallDark, px, py - ph / 2 - 0.12, pz - 0.1);
      glass.push(new THREE.BoxGeometry(pw, ph, 0.04).translate(px, py, pz - 0.11));
    } else {
      const s = Math.sign(px - cx);
      c.box(0.1, ph + 0.2, pw + 0.2, PALETTE.wallDark, px + s * 0.05, py, pz);
      glass.push(new THREE.BoxGeometry(0.04, ph, pw).translate(px + s * 0.11, py, pz));
    }
  }
  // Muntins: a cross over each big pane.
  for (const [px, py, pz, pw, ph, axis] of panes) {
    if (pw < 0.8) continue;
    if (axis === 'z') {
      c.box(0.05, ph, 0.04, PALETTE.wallDark, px, py, pz - 0.15);
      c.box(pw, 0.05, 0.04, PALETTE.wallDark, px, py, pz - 0.15);
    } else {
      const s = Math.sign(px - cx);
      c.box(0.04, ph, 0.05, PALETTE.wallDark, px + s * 0.15, py, pz);
      c.box(0.04, 0.05, pw, PALETTE.wallDark, px + s * 0.15, py, pz);
    }
  }

  // Jetty: deck with plank seams, piles down into the lake, low handrails along both sides and the tip.
  const { from, to, width: jw, deckY } = layout.jetty;
  const jx = from[0];
  const len = from[1] - to[1];
  const jz = (from[1] + to[1]) / 2;
  c.box(jw, 0.14, len, PALETTE.deck, jx, deckY - 0.07, jz);
  for (let z = to[1] + 0.5; z < from[1]; z += 1.0) {
    c.box(jw + 0.02, 0.02, 0.04, PALETTE.pile, jx, deckY + 0.002, z);
  }
  for (let z = to[1] + 0.2; z <= from[1] - 0.2; z += 2.5) {
    for (const s of [-1, 1]) {
      const bottom = layout.landHeightAt(jx + s * (jw / 2 - 0.05), z) - 0.3;
      const top = deckY + 0.95;
      c.cyl(0.11, 0.13, top - bottom, PALETTE.pile, jx + s * (jw / 2 - 0.05), (top + bottom) / 2, z, 7);
    }
  }
  for (const s of [-1, 1]) c.box(0.1, 0.1, len, PALETTE.deck, jx + s * (jw / 2 - 0.05), deckY + 0.85, jz);
  c.box(jw, 0.1, 0.1, PALETTE.deck, jx, deckY + 0.85, to[1] + 0.2);

  group.add(c.build('starlake-boathouse', 0x3a281c));

  const geo = mergeGeometries(glass, false);
  for (const g of glass) g.dispose();
  if (!geo) throw new Error('starlake: failed to merge window panes');
  const windows = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: WINDOW_GLOW }));
  windows.name = 'starlake-boathouse-windows';
  group.add(windows);
  return group;
}

/** The point `d` metres outside the shoreline at azimuth `a` (negative d: in the lake). */
function shorePoint(layout: StarlakeLayout, a: number, d: number): [number, number] {
  const r = layout.shoreRadiusAt(a) + d;
  return [r * Math.cos(a), r * Math.sin(a)];
}

/**
 * Near trees, in two parts so each builds in its own load stage: 'hillside' is a loose ring of pines at the foot of
 * the wooded hill and up its slope; 'shore' is a few round trees on the ring (clear of the walks, the meadow and the
 * boathouse) and boulders at the waterline and the hill foot. Trees and boulders on dry ground get colliders.
 */
export function buildTrees(layout: StarlakeLayout, seed: number, part: 'hillside' | 'shore'): { mesh: THREE.Mesh; colliders: Box[] } {
  const rng = mulberry32(seed + (part === 'hillside' ? 31 : 43));
  const colliders: Box[] = [];
  const c = new PieceCollector();
  const trunk = (x: number, y: number, z: number, scale: number): void => {
    colliders.push({ center: [x, y + 2, z], size: [0.6 * scale, 4, 0.6 * scale] });
  };

  if (part === 'hillside') {
    const count = 30;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.15;
      const [x, z] = shorePoint(layout, a, 17.5 + rng() * 11);
      const scale = 0.8 + rng() * 0.5;
      const y = layout.landHeightAt(x, z) - 0.2;
      const h = 7.5 * scale;
      c.cyl(0.18 * scale, 0.26 * scale, 1.8 * scale, PALETTE.trunk, x, y + 0.9 * scale, z, 6);
      for (let k = 0; k < 3; k++) {
        const r = (1.7 - k * 0.45) * scale;
        const ch = h * (0.46 - k * 0.07);
        c.cone(r, ch, k === 1 ? PALETTE.pineLight : PALETTE.pine, x, y + 1.5 * scale + k * h * 0.24 + ch / 2, z, 8);
      }
      trunk(x, y, z, scale);
    }
    return { mesh: c.build('starlake-pines', 0x26332b), colliders };
  }

  for (const [a, d] of [[2.3, 12], [3.9, 11.5], [4.75, 12.5], [5.6, 11]] as const) {
    const [x, z] = shorePoint(layout, a, d);
    const scale = 0.9 + rng() * 0.3;
    const y = layout.landHeightAt(x, z) - 0.2;
    c.cyl(0.2 * scale, 0.28 * scale, 3.2 * scale, PALETTE.trunk, x, y + 1.6 * scale, z, 6);
    c.sphere(1.7 * scale, PALETTE.leaf, x, y + 4.0 * scale, z, 9);
    c.sphere(1.2 * scale, PALETTE.pineLight, x + 0.8 * scale, y + 3.4 * scale, z + 0.5 * scale, 8);
    trunk(x, y, z, scale);
  }
  const [jx] = layout.jetty.from;
  for (let i = 0; i < 14; i++) {
    const a = rng() * Math.PI * 2;
    const atWater = i < 8;
    const [x, z] = shorePoint(layout, a, atWater ? -1.0 + rng() * 1.0 : 16 + rng() * 6);
    if (z > 0 && Math.abs(x - jx) < 3) continue;
    const r = atWater ? 0.3 + rng() * 0.35 : 0.6 + rng() * 0.5;
    const ground = layout.landHeightAt(x, z);
    c.add(new THREE.DodecahedronGeometry(r, 0), PALETTE.rock, x, ground + r * 0.25, z, rng() * 6, rng() * 0.5);
    if (!atWater) colliders.push({ center: [x, ground + r * 0.5, z], size: [r * 1.4, r * 1.6, r * 1.4] });
  }
  return { mesh: c.build('starlake-shore-trees', 0x26332b), colliders };
}

/** Reed beds along the waterline, thickest at the meadow's shore; no outline (an ink line would be thicker than a reed). */
export function buildReeds(layout: StarlakeLayout, seed: number): THREE.Mesh {
  const rng = mulberry32(seed + 57);
  const [jx] = layout.jetty.from;
  const reeds = new PieceCollector();
  const addClump = (a: number): void => {
    const [x, z] = shorePoint(layout, a, -0.9 + rng() * 1.1);
    if (z > 0 && Math.abs(x - jx) < 2.8) return;
    const base = Math.max(layout.landHeightAt(x, z), layout.waterY) - 0.1;
    const stems = 6 + Math.floor(rng() * 4);
    for (let s = 0; s < stems; s++) {
      const sx = x + (rng() - 0.5) * 0.8;
      const sz = z + (rng() - 0.5) * 0.8;
      const h = 0.9 + rng() * 0.8;
      const tiltX = (rng() - 0.5) * 0.3;
      const tiltZ = (rng() - 0.5) * 0.3;
      reeds.add(new THREE.ConeGeometry(0.035, h, 4), s % 3 === 0 ? PALETTE.reedDark : PALETTE.reed, sx, base + h / 2, sz, 0, tiltX, tiltZ);
      if (s % 3 === 1) reeds.cyl(0.045, 0.045, 0.22, PALETTE.cattail, sx + tiltZ * -h * 0.4, base + h * 0.82, sz + tiltX * h * 0.4, 5);
    }
  };
  for (let i = 0; i < 26; i++) addClump(rng() * Math.PI * 2);
  for (let i = 0; i < 14; i++) addClump((rng() - 0.5) * 1.0); // the meadow's shore
  return reeds.build('starlake-reeds', undefined, false);
}

/** One merged ring of dark forest silhouette at layout.treeline.radius, its top edge at treelineHeight(azimuth). */
export function buildTreeline(layout: StarlakeLayout): THREE.Mesh {
  const { radius } = layout.treeline;
  const n = TREELINE_SEGMENTS;
  const pos = new Float32Array((n + 1) * 2 * 3);
  const index: number[] = [];
  for (let i = 0; i <= n; i++) {
    const az = -Math.PI + (i / n) * Math.PI * 2;
    const x = radius * Math.cos(az);
    const z = radius * Math.sin(az);
    pos.set([x, 0, z], i * 6);
    pos.set([x, layout.treelineHeight(az), z], i * 6 + 3);
    if (i < n) {
      const b = i * 2;
      index.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: TREELINE_COLOR, side: THREE.DoubleSide }));
  mesh.name = 'starlake-treeline';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}
