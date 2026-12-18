import * as THREE from 'three';
import { PORTAL, RAINGARDEN } from '../../config';
import { mulberry32 } from '../../core/random';
import type { SeasonSurfaceUniforms } from '../../core/season';
import { PieceCollector } from '../../render/meshUtil';
import { createPaintedMaterial } from '../../render/painted';
import { createFlowers, type FlowerPatch, type Flowers } from '../grassland/flowers';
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
  lawnDark: 0x3d513b,
  lawnMid: 0x5b6e4b,
  lawnOlive: 0x737a50,
  lawnCool: 0x456253,
  soil: 0x4a3b30,
  basin: 0x3a3a31,
  under: 0x3e5034,
  gravel: 0xa29378,
  brick: 0x8c5a48,
  brickDark: 0x70473b,
  coping: 0x8d887f,
  hedge: 0x3f6339,
  hedgeLight: 0x5a8049,
  boxEdge: 0x3f6038,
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

/** Templates for scattered small pieces (non-indexed, unit size). */
const ICO = new THREE.IcosahedronGeometry(1, 0);
const BOX = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();

/** One scattered copy of a template: position, scale per axis, turn about Y, colour. */
interface Scatter { x: number; y: number; z: number; sx: number; sy: number; sz: number; rotY: number; color: number }

/**
 * Many small copies of one template merged into a single painted, vertex-coloured mesh, written straight into the
 * buffers. Much cheaper than a PieceCollector piece each (no per-piece geometry objects), for clumps, blossoms and
 * edging stones by the hundred. Normals follow the non-uniform scale. No outline.
 */
function scatterMesh(template: THREE.BufferGeometry, pieces: Scatter[], name: string, castShadow = false): THREE.Mesh {
  const tp = template.getAttribute('position');
  const tn = template.getAttribute('normal');
  const n = tp.count;
  const pos = new Float32Array(pieces.length * n * 3);
  const nor = new Float32Array(pieces.length * n * 3);
  const col = new Float32Array(pieces.length * n * 3);
  const c = new THREE.Color();
  let o = 0;
  for (const p of pieces) {
    const cs = Math.cos(p.rotY);
    const sn = Math.sin(p.rotY);
    c.setHex(p.color);
    for (let i = 0; i < n; i++, o += 3) {
      const lx = tp.getX(i) * p.sx;
      const ly = tp.getY(i) * p.sy;
      const lz = tp.getZ(i) * p.sz;
      pos[o] = p.x + lx * cs + lz * sn;
      pos[o + 1] = p.y + ly;
      pos[o + 2] = p.z - lx * sn + lz * cs;
      const nx = tn.getX(i) / p.sx;
      const ny = tn.getY(i) / p.sy;
      const nz = tn.getZ(i) / p.sz;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nor[o] = (nx * cs + nz * sn) * inv;
      nor[o + 1] = ny * inv;
      nor[o + 2] = (-nx * sn + nz * cs) * inv;
      col[o] = c.r;
      col[o + 1] = c.g;
      col[o + 2] = c.b;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, createPaintedMaterial({ vertexColors: true }));
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

/** A uniformly scaled scatter piece. */
const blob = (x: number, y: number, z: number, r: number, color: number, rotY = 0): Scatter =>
  ({ x, y, z, sx: r, sy: r, sz: r, rotY, color });

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Horizontal distance from (x, z) to the segment (x0, z0)-(x1, z1). */
function segDist(x: number, z: number, x0: number, z0: number, x1: number, z1: number): number {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const t = Math.min(1, Math.max(0, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
  const ex = x - (x0 + dx * t);
  const ez = z - (z0 + dz * t);
  return Math.sqrt(ex * ex + ez * ez);
}

/**
 * Damp lawns in watercolour patches (dark wet green, a muted mid green, olive and a cool green blended by
 * overlapping low-frequency waves), dark soil in the beds, borders and drifts, the pond basin, deep green under the
 * hedges.
 */
export function buildGardenTerrain(layout: RaingardenLayout): THREE.Mesh {
  const dark = new THREE.Color(PALETTE.lawnDark);
  const mid = new THREE.Color(PALETTE.lawnMid);
  const olive = new THREE.Color(PALETTE.lawnOlive);
  const cool = new THREE.Color(PALETTE.lawnCool);
  const lush = mid;
  const soil = new THREE.Color(PALETTE.soil);
  const basin = new THREE.Color(PALETTE.basin);
  const under = new THREE.Color(PALETTE.under);
  const col = new THREE.Color();
  const hedgeIn = layout.walls.inner - layout.hedge.depth;
  const [pcx, pcz] = layout.pond.center;
  // Widest distance of any border run from its axis, plus the soil blend.
  let borderBand = 0;
  for (const [x0, z0, x1, z1] of layout.borders.runs) {
    borderBand = Math.max(borderBand, Math.min(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1))));
  }
  borderBand += layout.borders.halfWidth + 0.6;
  // Drifts bucketed in a coarse grid, so each sample only tests the few nearby.
  const CELL = 8;
  const cellKey = (x: number, z: number): number => Math.floor(x / CELL + 64) * 256 + Math.floor(z / CELL + 64);
  const driftCells = new Map<number, RaingardenLayout['drifts']>();
  for (const d of layout.drifts) {
    const r = d.radius + 0.6;
    for (let cx = Math.floor((d.center[0] - r) / CELL); cx <= Math.floor((d.center[0] + r) / CELL); cx++) {
      for (let cz = Math.floor((d.center[1] - r) / CELL); cz <= Math.floor((d.center[1] + r) / CELL); cz++) {
        const k = cellKey(cx * CELL, cz * CELL);
        const list = driftCells.get(k) ?? [];
        list.push(d);
        driftCells.set(k, list);
      }
    }
  }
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
      // Lawn: three overlapping washes at different scales and angles.
      const w1 = 0.5 + 0.5 * Math.sin(x * 0.083 + 1.3) * Math.cos(z * 0.071 - 0.4);
      const w2 = 0.5 + 0.5 * Math.sin((x + z) * 0.151 + 2.1) * Math.sin((x - z) * 0.117);
      const w3 = 0.5 + 0.5 * Math.sin(x * 0.37 + Math.sin(z * 0.29) * 1.5) * Math.cos(z * 0.31 - x * 0.12);
      col.copy(dark).lerp(mid, w1).lerp(olive, w2 * w2 * 0.75).lerp(cool, w3 * 0.45);
      // Soil showing between the flowers of the borders and drifts.
      // The borders all lie along the axes and round the pond: skip the distance tests well away from them.
      const bh = layout.borders.halfWidth;
      const { radius: rr, gapHalfAngle } = layout.borders.ring;
      const reach = bh + 0.5;
      let near = Infinity;
      if (Math.min(Math.abs(x), Math.abs(z)) < borderBand) {
        for (const [x0, z0, x1, z1] of layout.borders.runs) near = Math.min(near, segDist(x, z, x0, z0, x1, z1));
      }
      const pr = Math.sqrt((x - pcx) ** 2 + (z - pcz) ** 2);
      if (Math.abs(pr - rr) < reach) {
        const az = Math.atan2(z - pcz, x - pcx);
        const offAxis = Math.abs(((az % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2) - Math.PI / 4);
        if (offAxis < Math.PI / 4 - gapHalfAngle + 0.05) near = Math.min(near, Math.abs(pr - rr));
      }
      let soilMix = 1 - smooth(bh - 0.3, reach, near);
      const cell = driftCells.get(cellKey(x, z));
      if (cell) for (const dft of cell) {
        const d2 = (x - dft.center[0]) ** 2 + (z - dft.center[1]) ** 2;
        if (d2 > (dft.radius + 0.6) ** 2) continue;
        const d = Math.sqrt(d2);
        soilMix = Math.max(soilMix, 0.55 * (1 - smooth(dft.radius - 0.8, dft.radius + 0.6, d)));
      }
      return soilMix > 0 ? col.lerp(soil, soilMix * 0.85) : col;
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
    // Brick from below the ground up to the coping, whose top is at the full wall height (the collider's top).
    const brickH = h - 0.14 + 0.3;
    walls.box(outer * 2, brickH, t, PALETTE.brick, 0, brickH / 2 - 0.3, s * mid);
    walls.box(t, brickH, outer * 2, PALETTE.brick, s * mid, brickH / 2 - 0.3, 0);
    walls.box(outer * 2 + 0.2, 0.14, t + 0.16, PALETTE.coping, 0, h - 0.07, s * mid);
    walls.box(t + 0.16, 0.14, outer * 2 + 0.2, PALETTE.coping, s * mid, h - 0.07, 0);
    // A few brick-dark courses on the inner face above the hedge.
    for (const y of [2.0, 2.3]) {
      walls.box(outer * 2, 0.05, 0.02, PALETTE.brickDark, 0, y, s * (inner + 0.005));
      walls.box(0.02, 0.05, outer * 2, PALETTE.brickDark, s * (inner + 0.005), y, 0);
    }
    // Piers on the outer faces every 8 m (the hedge hides the inner faces).
    for (let k = -inner + 4; k <= inner - 4; k += 8) {
      walls.box(0.7, h + 0.3, 0.25, PALETTE.brickDark, k, h / 2 - 0.15, s * (outer + 0.12));
      walls.box(0.25, h + 0.3, 0.7, PALETTE.brickDark, s * (outer + 0.12), h / 2 - 0.15, k);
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

/**
 * Leafy clumps along the hedge's top and inner face, in two greens, so it reads as a hedge rather than a block: one
 * mesh with no outline (the hedge body carries the ink line).
 */
export function buildHedgeTufts(layout: RaingardenLayout): THREE.Mesh {
  const rng = mulberry32(RAINGARDEN.seed + 41);
  const pieces: Scatter[] = [];
  const { inner } = layout.walls;
  const { depth: d, height: hh } = layout.hedge;
  const hIn = inner - d;
  const shedHalf = layout.shed.size[0] / 2 + 0.3;
  const tones = [PALETTE.hedgeLight, PALETTE.hedge, PALETTE.leaf];
  /** Clumps along a hedge side: `at(t)` gives the point on the inner face line, `n` the inward normal. */
  const side = (len: number, at: (u: number) => [number, number], nx: number, nz: number, skip?: (x: number, z: number) => boolean): void => {
    for (let u = 0.7; u < len - 0.5; u += 1.5) {
      const [x, z] = at(u + (rng() - 0.5) * 0.4);
      if (skip?.(x, z)) continue;
      // On top, a little back from the face.
      pieces.push({
        x: x - nx * (d * 0.45), y: hh - 0.12, z: z - nz * (d * 0.45),
        sx: 0.75 + rng() * 0.25, sy: 0.32 + rng() * 0.1, sz: 0.75 + rng() * 0.25, rotY: rng() * 6, color: tones[Math.floor(rng() * 2)],
      });
      // On the face, at varying heights.
      if (rng() < 0.7) {
        pieces.push({
          x: x + nx * 0.05, y: 0.5 + rng() * 0.9, z: z + nz * 0.05,
          sx: 0.55, sy: 0.45 + rng() * 0.2, sz: 0.55, rotY: rng() * 6, color: tones[Math.floor(rng() * 3)],
        });
      }
    }
  };
  const L = inner * 2;
  side(L, (u) => [-inner + u, hIn], 0, -1);
  side(L, (u) => [-inner + u, -hIn], 0, 1, (x) => Math.abs(x - layout.shed.center[0]) < shedHalf);
  side(L - 2 * d, (u) => [hIn, -hIn + u], -1, 0);
  side(L - 2 * d, (u) => [-hIn, -hIn + u], 1, 0);
  return scatterMesh(ICO, pieces, 'raingarden-hedge-tufts');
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

/**
 * Every flower in the garden as one createFlowers (two draw calls): the round beds, the borders lining the paths and
 * the drifts on the lawns, each with its own radius and count. Also a ring of edging stones round each bed and low
 * clipped box edging along the borders' gravel side.
 */
export function buildFlowerBeds(
  layout: RaingardenLayout,
  season?: SeasonSurfaceUniforms,
): { flowers: Flowers; edging: THREE.Mesh; boxEdging: THREE.Mesh } {
  const rng = mulberry32(RAINGARDEN.seed + 7);
  const patches: FlowerPatch[] = [
    ...layout.flowerBeds.map((b) => ({ x: b.center[0], z: b.center[1], radius: b.radius - 0.4, count: 110 + Math.floor(rng() * 40) })),
    ...layout.drifts.map((b) => ({ x: b.center[0], z: b.center[1], radius: b.radius, count: Math.round(b.radius * b.radius * 7 + rng() * 10) })),
    ...layout.borders.patches.map((b) => ({ x: b.center[0], z: b.center[1], radius: b.radius, count: 22 + Math.floor(rng() * 10) })),
  ];
  const flowers = createFlowers(layout.heightAt, patches, RAINGARDEN.seed + 5, { seasonal: season });
  flowers.group.name = 'raingarden-flowers';
  const stones: Scatter[] = [];
  for (const b of layout.flowerBeds) {
    const n = Math.round((Math.PI * 2 * b.radius) / 0.45);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = b.center[0] + b.radius * Math.cos(a);
      const z = b.center[1] + b.radius * Math.sin(a);
      stones.push({ x, y: layout.heightAt(x, z) + 0.04, z, sx: 0.18, sy: 0.16, sz: 0.36, rotY: -a, color: i % 2 ? PALETTE.stone : PALETTE.stoneDark });
    }
  }
  const box = new PieceCollector();
  const bh = layout.borders.halfWidth;
  for (const [x0, z0, x1, z1] of layout.borders.runs) {
    const alongZ = Math.abs(x1 - x0) < 1e-6;
    // On the gravel side of the strip.
    const ox = alongZ ? -Math.sign(x0) * bh : 0;
    const oz = alongZ ? 0 : -Math.sign(z0) * bh;
    const len = Math.hypot(x1 - x0, z1 - z0) + 1.2;
    box.box(alongZ ? 0.28 : len, 0.3, alongZ ? len : 0.28, PALETTE.boxEdge, (x0 + x1) / 2 + ox, 0.13, (z0 + z1) / 2 + oz);
  }
  return {
    flowers,
    edging: scatterMesh(BOX, stones, 'raingarden-bed-edging'),
    boxEdging: box.build('raingarden-border-edging', 0x24381f),
  };
}

/** Trees: trunks and three-ball crowns, one outlined mesh. */
export function buildTrees(layout: RaingardenLayout): THREE.Group {
  const c = new PieceCollector();
  for (const t of layout.trees) {
    const s = t.scale;
    const y = layout.heightAt(t.x, t.z) - 0.15;
    c.cyl(0.2 * s, 0.3 * s, 3.4 * s, PALETTE.trunk, t.x, y + 1.7 * s, t.z, 7);
    c.sphere(2.1 * s, PALETTE.leaf, t.x, y + 4.4 * s, t.z, 8);
    c.sphere(1.5 * s, PALETTE.leafLight, t.x + 1.1 * s, y + 3.8 * s, t.z + 0.6 * s, 7);
    c.sphere(1.4 * s, PALETTE.leafDark, t.x - 1.0 * s, y + 3.6 * s, t.z - 0.7 * s, 7);
  }
  const group = new THREE.Group();
  group.name = 'raingarden-trees';
  group.add(c.build('raingarden-tree-meshes', 0x26331f));
  return group;
}

/** Flowering shrubs: rounded bushes (outlined) dotted with blossoms (no outline: an ink line would be wider than a 12 cm blossom). */
export function buildShrubs(layout: RaingardenLayout): THREE.Group {
  const rng = mulberry32(RAINGARDEN.seed + 29);
  const c = new PieceCollector();
  const bloom: Scatter[] = [];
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
      bloom.push(blob(bx, y + r * 0.7 + Math.sin(e) * r * 0.78, bz, 0.08 + rng() * 0.04, tone));
    }
  }

  const group = new THREE.Group();
  group.name = 'raingarden-shrubs';
  group.add(c.build('raingarden-shrub-meshes', 0x26331f), scatterMesh(ICO, bloom, 'raingarden-blossoms'));
  return group;
}

/** Rose arch: height of its legs, and the rise of its curved top as a fraction of its half span. */
export const ARCH_LEG = 2.2;
export const ARCH_RISE = 0.55;

/** The rose arch over the south path: two pairs of posts, a curved top, climbing roses (no outline on the roses). */
export function buildRoseArch(layout: RaingardenLayout): THREE.Group {
  const rng = mulberry32(RAINGARDEN.seed + 31);
  const c = new PieceCollector();
  const bloom: Scatter[] = [];
  // Two pairs of posts either side of the path (across X), a curved top of short segments, roses climbing it. The
  // arch's curve lies in the X-Y plane, so it reads as an arch from along the path.
  const [ax, az] = layout.arbour.center;
  const half = layout.arbour.span / 2;
  const depth = layout.arbour.depth;
  const legH = ARCH_LEG;
  const rise = half * ARCH_RISE;
  for (const dz of [-depth / 2, depth / 2]) {
    for (const sx of [-1, 1]) c.box(0.12, legH, 0.12, PALETTE.arch, ax + sx * half, legH / 2, az + dz);
    const segs = 9;
    for (let i = 0; i < segs; i++) {
      const am = ((i + 0.5) / segs) * Math.PI;
      const len = half * (Math.PI / segs) + 0.04;
      // Along the arc from -X (am = 0) over the top to +X; the segment's long side follows the tangent.
      c.box(len, 0.1, 0.1, PALETTE.arch, ax - Math.cos(am) * half, legH + Math.sin(am) * rise, az + dz, 0, 0,
        Math.atan2(Math.cos(am) * rise, Math.sin(am) * half));
    }
  }
  for (let i = 0; i < 9; i++) {
    const a = ((i + 0.5) / 9) * Math.PI;
    c.box(0.06, 0.06, depth + 0.12, PALETTE.arch, ax - Math.cos(a) * half, legH + Math.sin(a) * rise + 0.04, az);
  }
  for (let i = 0; i < 44; i++) {
    const onTop = i < 24;
    let x: number;
    let y: number;
    let z: number;
    if (onTop) {
      const a = rng() * Math.PI;
      x = ax - Math.cos(a) * half;
      y = legH + Math.sin(a) * rise + 0.08 + (rng() - 0.3) * 0.15;
      z = az + (rng() - 0.5) * (depth + 0.3);
    } else {
      x = ax + (rng() < 0.5 ? -1 : 1) * (half + (rng() - 0.5) * 0.15);
      y = 0.3 + rng() * (legH - 0.3);
      z = az + (rng() < 0.5 ? -1 : 1) * depth / 2 + (rng() - 0.5) * 0.2;
    }
    bloom.push(blob(x, y, z, 0.16, PALETTE.leafDark, rng() * 6));
    if (i % 2 === 0) bloom.push(blob(x + 0.05, y + 0.07, z + 0.06, 0.075, i % 4 ? PALETTE.rose : PALETTE.roseLight));
  }
  const group = new THREE.Group();
  group.name = 'raingarden-rose-arch';
  group.add(c.build('raingarden-arch', 0x2e261f), scatterMesh(ICO, bloom, 'raingarden-roses'));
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
