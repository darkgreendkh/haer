import * as THREE from 'three';
import { PORTAL, RAINGARDEN } from '../../config';
import { mulberry32 } from '../../core/random';
import { PieceCollector } from '../../render/meshUtil';
import { createFlowers, type Flowers } from '../grassland/flowers';
import type { Box } from '../interior/layout';
import { buildHeightMesh } from '../world/terrain';
import { GRAVEL_HALF_WIDTH, type RaingardenLayout } from './layout';

/** Covers the walls with a little to spare; nothing outside them is seen from the ground. */
export const TERRAIN_SIZE = 112;
/**
 * 89 cells of about 1.26 m: 89 is prime, so no cell edge falls on a whole-metre coordinate (Rapier's heightfield
 * can miss a down-ray that lies exactly on a cell edge; see starlake/shore.ts).
 */
export const TERRAIN_SAMPLES = 90;

/** Wet, slightly darkened colours: damp lawn, rain-dark gravel and brick, deep hedge green. */
const PALETTE = {
  lawn: 0x5f7d4b,
  lawnLush: 0x557545,
  soil: 0x4e3d30,
  basin: 0x3a3a31,
  under: 0x3e5034,
  gravel: 0xa29378,
  brick: 0x7e5547,
  brickDark: 0x6a463b,
  coping: 0x8d887f,
  hedge: 0x3a5a37,
  hedgeLight: 0x46683f,
  trunk: 0x4f3b2c,
  leaf: 0x46703f,
  leafLight: 0x588548,
  leafDark: 0x355a35,
  blossomPink: 0xe3a0b4,
  blossomWhite: 0xeee8e0,
  blossomLilac: 0xb7a0d6,
  rose: 0xc9506a,
  roseLight: 0xe58ea2,
  arch: 0x6a5a4a,
  stone: 0x948a7a,
  stoneDark: 0x7d7466,
  shedWall: 0x7c8a77,
  shedTrim: 0xd6d0c2,
  shedRoof: 0x4d5a5e,
  wood: 0x6e5440,
  barrel: 0x5e4634,
  pot: 0xa8664a,
};
/** The treeline silhouette beyond the walls: dark green-grey, softened by the fog. */
export const TREELINE_COLOR = new THREE.Color(0x3d4a40);
const TREELINE_RADIUS = 74;
const TREELINE_SEGMENTS = 1024;

/** Template for small blossoms and leaves: cloned and scaled per piece (cheaper than building a polyhedron each time). */
const ICO = new THREE.IcosahedronGeometry(1, 0);
const ico = (r: number): THREE.BufferGeometry => ICO.clone().scale(r, r, r);

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Damp lawns, dark soil in the beds, the pond basin, deep green under the hedges. */
export function buildGardenTerrain(layout: RaingardenLayout): THREE.Mesh {
  const lawn = new THREE.Color(PALETTE.lawn);
  const lush = new THREE.Color(PALETTE.lawnLush);
  const soil = new THREE.Color(PALETTE.soil);
  const basin = new THREE.Color(PALETTE.basin);
  const under = new THREE.Color(PALETTE.under);
  const col = new THREE.Color();
  const hedgeIn = layout.walls.inner - layout.hedge.depth;
  const [pcx, pcz] = layout.pond.center;
  return buildHeightMesh({
    heightAt: layout.heightAt,
    size: TERRAIN_SIZE,
    samples: TERRAIN_SAMPLES,
    name: 'raingarden-terrain',
    colorAt(x, z) {
      if ((x - pcx) ** 2 + (z - pcz) ** 2 < layout.pond.radius ** 2) return basin;
      if (Math.max(Math.abs(x), Math.abs(z)) > hedgeIn - 0.3) return under;
      for (const b of layout.flowerBeds) {
        const d2 = (x - b.center[0]) ** 2 + (z - b.center[1]) ** 2;
        if (d2 >= b.radius * b.radius) continue;
        const d = Math.sqrt(d2);
        return col.copy(soil).lerp(lush, smooth(b.radius - 0.8, b.radius, d));
      }
      return col.copy(lawn).lerp(lush, 0.5 + 0.5 * Math.sin(x * 0.19) * Math.cos(z * 0.23));
    },
  });
}

/** The gravel paths (flat at the path level, just above the ground) and the stone coping round the pond. */
export function buildPathsAndPond(layout: RaingardenLayout): THREE.Mesh {
  const c = new PieceCollector();
  const y = 0.02;
  for (const [x0, z0, x1, z1] of layout.gravel.segments) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const g = new THREE.PlaneGeometry(GRAVEL_HALF_WIDTH * 2, len);
    g.rotateX(-Math.PI / 2);
    c.add(g, PALETTE.gravel, (x0 + x1) / 2, y, (z0 + z1) / 2, Math.atan2(x1 - x0, z1 - z0));
  }
  const R = layout.gravel.ringRadius;
  const ring = new THREE.RingGeometry(R - GRAVEL_HALF_WIDTH, R + GRAVEL_HALF_WIDTH, 96, 1);
  ring.rotateX(-Math.PI / 2);
  c.add(ring, PALETTE.gravel, layout.pond.center[0], y + 0.001, layout.pond.center[1]);

  // Coping: a ring of stone blocks on the pond's rim, alternating tones.
  const n = 40;
  const r0 = layout.pond.radius;
  const r1 = layout.copingRadius;
  const rm = (r0 + r1) / 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const len = 2 * rm * Math.tan(Math.PI / n) + 0.02;
    c.box(r1 - r0 + 0.1, 0.28, len, i % 2 ? PALETTE.stone : PALETTE.stoneDark,
      layout.pond.center[0] + rm * Math.cos(a), 0.1, layout.pond.center[1] + rm * Math.sin(a), -a);
  }
  return c.build('raingarden-paths', 0x4c4740, true);
}

/** Brick walls with a stone coping and piers, and the clipped hedge along their inside. */
export function buildWallsAndHedges(layout: RaingardenLayout): THREE.Group {
  const group = new THREE.Group();
  group.name = 'raingarden-walls';
  const { inner, thickness: t, height: h } = layout.walls;
  const outer = inner + t;
  const mid = inner + t / 2;
  const walls = new PieceCollector();
  for (const s of [-1, 1]) {
    walls.box(outer * 2, h, t, PALETTE.brick, 0, h / 2 - 0.3, s * mid);
    walls.box(t, h, outer * 2, PALETTE.brick, s * mid, h / 2 - 0.3, 0);
    walls.box(outer * 2 + 0.2, 0.14, t + 0.16, PALETTE.coping, 0, h - 0.23, s * mid);
    walls.box(t + 0.16, 0.14, outer * 2 + 0.2, PALETTE.coping, s * mid, h - 0.23, 0);
    // Piers on the outer faces every 8 m (the hedge hides the inner faces).
    for (let k = -inner + 4; k <= inner - 4; k += 8) {
      walls.box(0.7, h + 0.1, 0.25, PALETTE.brickDark, k, (h + 0.1) / 2 - 0.3, s * (outer + 0.12));
      walls.box(0.25, h + 0.1, 0.7, PALETTE.brickDark, s * (outer + 0.12), (h + 0.1) / 2 - 0.3, k);
    }
  }
  group.add(walls.build('raingarden-wall', 0x4a3029));

  // Hedge: a clipped block with a rounded top.
  const hedge = new PieceCollector();
  const { depth: d, height: hh } = layout.hedge;
  const hIn = inner - d;
  const sx0 = layout.shed.center[0];
  const shedHalf = layout.shed.size[0] / 2 + 0.05;
  const bodyH = hh - 0.3;
  const run = (x0: number, x1: number, z0: number, z1: number, tone: number): void => {
    const w = x1 - x0;
    const dd = z1 - z0;
    hedge.box(w, bodyH + 0.1, dd, tone, (x0 + x1) / 2, bodyH / 2 - 0.1, (z0 + z1) / 2);
    const along = w > dd;
    const top = new THREE.CylinderGeometry(1, 1, along ? w : dd, 12, 1);
    // Flattened half-round: radius half the hedge depth across, 0.32 m up.
    top.scale(along ? 0.32 : w / 2, 1, along ? dd / 2 : 0.32);
    hedge.add(top, PALETTE.hedgeLight, (x0 + x1) / 2, bodyH - 0.02, (z0 + z1) / 2, 0, along ? 0 : Math.PI / 2, along ? Math.PI / 2 : 0);
  };
  run(-inner, inner, hIn, inner, PALETTE.hedge);
  run(-inner, sx0 - shedHalf, -inner, -hIn, PALETTE.hedge);
  run(sx0 + shedHalf, inner, -inner, -hIn, PALETTE.hedge);
  run(-inner, -hIn, -hIn, hIn, PALETTE.hedge);
  run(hIn, inner, -hIn, hIn, PALETTE.hedge);
  group.add(hedge.build('raingarden-hedge', 0x22361f));
  return group;
}

/** One merged ring of dark treeline silhouette beyond the walls; fogged like the rest of the scene. */
export function buildTreeline(seed: number): THREE.Mesh {
  const rng = mulberry32(seed + 13);
  // Gentle swells (sines) under rows of rounded crowns (square roots of |sin|: round tops, notches between trees).
  const swells = [[2.0, 3], [1.3, 7], [0.8, 13]].map(([amp, freq]) => [amp, freq, rng() * Math.PI * 2]);
  const crowns = [[1.7, 70], [1.0, 151]].map(([amp, freq]) => [amp, freq, rng() * Math.PI * 2]);
  const n = TREELINE_SEGMENTS;
  const pos = new Float32Array((n + 1) * 2 * 3);
  const index: number[] = [];
  for (let i = 0; i <= n; i++) {
    const az = -Math.PI + (i / n) * Math.PI * 2;
    let top = 11;
    for (const [amp, freq, phase] of swells) top += amp * Math.sin(freq * az + phase);
    for (const [amp, freq, phase] of crowns) top += amp * Math.sqrt(Math.abs(Math.sin(freq * az + phase)));
    const x = TREELINE_RADIUS * Math.cos(az);
    const z = TREELINE_RADIUS * Math.sin(az);
    pos.set([x, -4, z], i * 6);
    pos.set([x, top, z], i * 6 + 3);
    if (i < n) {
      const b = i * 2;
      index.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: TREELINE_COLOR, side: THREE.DoubleSide }));
  mesh.name = 'raingarden-treeline';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/** The flower beds: createFlowers in each bed and a ring of edging stones. */
export function buildFlowerBeds(layout: RaingardenLayout): { flowers: Flowers; edging: THREE.Mesh } {
  const flowers = createFlowers(
    layout.heightAt,
    layout.flowerBeds.map((b) => ({ x: b.center[0], z: b.center[1] })),
    RAINGARDEN.seed + 5,
    { radius: 2.6, perPatch: [110, 150] },
  );
  flowers.group.name = 'raingarden-flowers';
  const c = new PieceCollector();
  for (const b of layout.flowerBeds) {
    const n = Math.round((Math.PI * 2 * b.radius) / 0.45);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = b.center[0] + b.radius * Math.cos(a);
      const z = b.center[1] + b.radius * Math.sin(a);
      c.box(0.18, 0.16, 0.36, i % 2 ? PALETTE.stone : PALETTE.stoneDark, x, layout.heightAt(x, z) + 0.04, z, -a);
    }
  }
  return { flowers, edging: c.build('raingarden-bed-edging', undefined, false) };
}

/**
 * Trees and flowering shrubs: one outlined mesh, plus the blossoms as one mesh with no outline (an ink line would be
 * wider than a 12 cm blossom).
 */
export function buildTreesAndShrubs(layout: RaingardenLayout): THREE.Group {
  const rng = mulberry32(RAINGARDEN.seed + 29);
  const c = new PieceCollector();
  const bloom = new PieceCollector();
  for (const t of layout.trees) {
    const s = t.scale;
    const y = layout.heightAt(t.x, t.z) - 0.15;
    c.cyl(0.2 * s, 0.3 * s, 3.4 * s, PALETTE.trunk, t.x, y + 1.7 * s, t.z, 7);
    c.sphere(2.1 * s, PALETTE.leaf, t.x, y + 4.4 * s, t.z, 8);
    c.sphere(1.5 * s, PALETTE.leafLight, t.x + 1.1 * s, y + 3.8 * s, t.z + 0.6 * s, 7);
    c.sphere(1.4 * s, PALETTE.leafDark, t.x - 1.0 * s, y + 3.6 * s, t.z - 0.7 * s, 7);
  }
  const blossoms = [PALETTE.blossomPink, PALETTE.blossomWhite, PALETTE.blossomLilac];
  for (const [i, sh] of layout.shrubs.entries()) {
    const y = layout.heightAt(sh.x, sh.z);
    const r = sh.radius;
    c.add(new THREE.SphereGeometry(r, 7, 5).scale(1, 0.8, 1), i % 2 ? PALETTE.leaf : PALETTE.leafDark, sh.x, y + r * 0.7, sh.z);
    const tone = blossoms[i % blossoms.length];
    for (let k = 0; k < 9; k++) {
      const a = rng() * Math.PI * 2;
      const e = 0.2 + rng() * 0.9;
      const bx = sh.x + Math.cos(a) * Math.cos(e) * r * 0.95;
      const bz = sh.z + Math.sin(a) * Math.cos(e) * r * 0.95;
      bloom.add(ico(0.08 + rng() * 0.04), tone, bx, y + r * 0.7 + Math.sin(e) * r * 0.78, bz);
    }
  }

  const group = new THREE.Group();
  group.name = 'raingarden-garden-plants';
  group.add(c.build('raingarden-plants', 0x26331f), bloom.build('raingarden-blossoms', undefined, false));
  return group;
}

/** The rose arch over the east path: two pairs of posts, a curved top, climbing roses (no outline on the roses). */
export function buildRoseArch(layout: RaingardenLayout): THREE.Group {
  const rng = mulberry32(RAINGARDEN.seed + 31);
  const c = new PieceCollector();
  const bloom = new PieceCollector();
  // Two pairs of posts either side of the path, a curved top of short segments, roses climbing it.
  const [ax, az] = layout.arbour.center;
  const half = layout.arbour.span / 2;
  const legH = 2.2;
  for (const dx of [-layout.arbour.depth / 2, layout.arbour.depth / 2]) {
    for (const sz of [-1, 1]) c.box(0.12, legH, 0.12, PALETTE.arch, ax + dx, legH / 2, az + sz * half);
    const segs = 9;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI;
      const a1 = ((i + 1) / segs) * Math.PI;
      const am = (a0 + a1) / 2;
      const len = half * (a1 - a0) + 0.04;
      c.box(0.1, 0.1, len, PALETTE.arch, ax + dx, legH + Math.sin(am) * half * 0.55, az - Math.cos(am) * half, 0,
        -Math.atan2(Math.cos(am) * 0.55, Math.sin(am)));
    }
  }
  for (let i = 0; i < 9; i++) {
    const a = ((i + 0.5) / 9) * Math.PI;
    c.box(layout.arbour.depth + 0.12, 0.06, 0.06, PALETTE.arch, ax, legH + Math.sin(a) * half * 0.55 + 0.04, az - Math.cos(a) * half);
  }
  for (let i = 0; i < 40; i++) {
    const onTop = i < 22;
    let x: number;
    let y: number;
    let z: number;
    if (onTop) {
      const a = rng() * Math.PI;
      x = ax + (rng() - 0.5) * (layout.arbour.depth + 0.3);
      y = legH + Math.sin(a) * half * 0.55 + 0.08 + (rng() - 0.3) * 0.15;
      z = az - Math.cos(a) * half;
    } else {
      x = ax + (rng() < 0.5 ? -1 : 1) * layout.arbour.depth / 2 + (rng() - 0.5) * 0.2;
      y = 0.3 + rng() * (legH - 0.3);
      z = az + (rng() < 0.5 ? -1 : 1) * (half + (rng() - 0.5) * 0.15);
    }
    bloom.add(ico(0.16), PALETTE.leafDark, x, y, z, rng() * 6);
    if (i % 2 === 0) bloom.add(ico(0.075), i % 4 ? PALETTE.rose : PALETTE.roseLight, x + 0.06, y + 0.07, z + 0.05);
  }
  const group = new THREE.Group();
  group.name = 'raingarden-rose-arch';
  group.add(c.build('raingarden-arch', 0x2e261f), bloom.build('raingarden-roses', undefined, false));
  return group;
}

/** The potting shed against the south wall: the return door's alcove in its north wall, a pent roof, a window. */
export function buildShed(layout: RaingardenLayout): { group: THREE.Group; colliders: Box[] } {
  const group = new THREE.Group();
  group.name = 'raingarden-shed';
  const c = new PieceCollector();
  const [cx, , cz] = layout.shed.center;
  const [w, h, d] = layout.shed.size;
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const zBack = cz - d / 2;
  const zFront = cz + d / 2;
  const doorZ = layout.returnDoor.position[2];
  const W = PORTAL.doorWidth;
  const H = PORTAL.doorHeight;
  const alcoveZ = doorZ - 1.5;
  const backH = h + 0.5;

  // Walls: two side blocks, the block behind the door alcove, the lintel block above it (front face at zFront).
  const sideW = (w - W) / 2;
  c.box(sideW, h + 0.1, d, PALETTE.shedWall, x0 + sideW / 2, h / 2 - 0.05, cz);
  c.box(sideW, h + 0.1, d, PALETTE.shedWall, x1 - sideW / 2, h / 2 - 0.05, cz);
  c.box(W, h + 0.1, alcoveZ - zBack, PALETTE.shedWall, cx, h / 2 - 0.05, (zBack + alcoveZ) / 2);
  c.box(W, h - H, zFront - alcoveZ, PALETTE.shedWall, cx, H + (h - H) / 2, (alcoveZ + zFront) / 2);
  // Pent roof sloping down toward the garden: a tilted wedge on the walls (its underside stays above the door and
  // the gem) and the overhanging roof slab on top.
  const pitch = Math.atan2(backH - h, d);
  const roofTopAt = (z: number): number => h + ((zFront - z) / d) * (backH - h);
  const wedge = backH - h + 0.05;
  c.box(w, wedge, d - 0.1, PALETTE.shedWall, cx, roofTopAt(cz) - wedge / 2, cz, 0, pitch);
  const roofLen = Math.hypot(backH - h, d) + 0.9;
  c.box(w + 0.6, 0.14, roofLen, PALETTE.shedRoof, cx, roofTopAt(cz + 0.35) + 0.07, cz + 0.35, 0, pitch);
  // Corner posts, a window with a white frame on the front face, a plank skirting.
  for (const x of [x0, x1]) c.box(0.16, h, 0.16, PALETTE.shedTrim, x, h / 2, zFront);
  const winX = x1 - sideW / 2;
  c.box(0.95, 0.8, 0.06, 0x3a4446, winX, 1.65, zFront + 0.02);
  c.box(1.05, 0.08, 0.1, PALETTE.shedTrim, winX, 2.08, zFront + 0.04);
  c.box(1.05, 0.08, 0.1, PALETTE.shedTrim, winX, 1.22, zFront + 0.04);
  c.box(0.08, 0.86, 0.1, PALETTE.shedTrim, winX - 0.5, 1.65, zFront + 0.04);
  c.box(0.08, 0.86, 0.1, PALETTE.shedTrim, winX + 0.5, 1.65, zFront + 0.04);
  c.box(0.05, 0.8, 0.08, PALETTE.shedTrim, winX, 1.65, zFront + 0.04);
  c.box(1.1, 0.12, 0.25, PALETTE.wood, winX, 1.18, zFront + 0.14);
  for (let k = 0; k < 3; k++) {
    c.cyl(0.09, 0.07, 0.16, PALETTE.pot, winX - 0.35 + k * 0.35, 1.32, zFront + 0.14, 7);
    c.sphere(0.1, k === 1 ? PALETTE.blossomPink : PALETTE.leafLight, winX - 0.35 + k * 0.35, 1.47, zFront + 0.14, 6);
  }
  // A water butt by the west corner.
  c.cyl(0.38, 0.34, 0.95, PALETTE.barrel, x0 + 0.6, 0.48, zFront + 0.55, 10);
  c.cyl(0.4, 0.4, 0.05, PALETTE.wood, x0 + 0.6, 0.97, zFront + 0.55, 10);
  group.add(c.build('raingarden-shed', 0x3a3a34));
  const colliders: Box[] = [{ center: [x0 + 0.6, 0.5, zFront + 0.55], size: [0.8, 1, 0.8] }];
  return { group, colliders };
}
