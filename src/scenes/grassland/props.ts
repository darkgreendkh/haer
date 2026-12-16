import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CASTLE, FLOWERS, WORLD } from '../../config';
import { mulberry32 } from '../../core/random';
import { createSeasonalPaintedMaterial } from '../../render/seasonalPainted';
import { addOutline } from '../../render/outline';
import { createFlowers } from './flowers';
import { castleRoute } from './castle/route';
import type { HeightFn } from './terrain';

const TREE_COUNT = 30;
const TREE_MIN_DIST = 12;
const ROCK_COUNT = 60;
const ROCK_MIN_DIST = 4;
/** Rocks keep this far from tree trunks. */
const ROCK_TREE_CLEARANCE = 3;
const SPAWN_CLEAR_RADIUS = 15;
/** Castle half-width (about 10 m) plus margin, beyond the route's flattened band. */
const CASTLE_CLEAR_MARGIN = 12;
const EDGE_MARGIN = 10;
/** Flower patches reach about 5 m from their centre, so keep centres further out than props. */
const FLOWER_EXTRA_CLEARANCE = 6;
const FLOWER_PATCH_MIN_DIST = 8;

export type PropCollider =
  | { kind: 'box'; center: THREE.Vector3; halfExtents: THREE.Vector3; rotationY?: number }
  | { kind: 'cylinder'; center: THREE.Vector3; radius: number; halfHeight: number };

/**
 * Deterministic rejection sampling of up to `count` points in a disc of `radius` around the origin, at least
 * `minDist` apart and not excluded. Gives up after count * 30 attempts and returns what it has.
 */
export function scatterPoints(
  seed: number,
  count: number,
  radius: number,
  minDist: number,
  exclude: (x: number, z: number) => boolean,
): Array<{ x: number; z: number }> {
  const rand = mulberry32(seed);
  const pts: Array<{ x: number; z: number }> = [];
  for (let attempt = 0; attempt < count * 30 && pts.length < count; attempt++) {
    const r = radius * Math.sqrt(rand());
    const a = rand() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (exclude(x, z)) continue;
    if (pts.some((p) => Math.hypot(p.x - x, p.z - z) < minDist)) continue;
    pts.push({ x, z });
  }
  return pts;
}

/** True where nothing may be placed: the spawn clearing, the castle's route and the outer rim. */
function excluded(x: number, z: number, extra = 0): boolean {
  return (
    Math.hypot(x, z) < SPAWN_CLEAR_RADIUS + extra ||
    castleRoute.distanceTo(x, z, CASTLE.route.bandHalfWidth + CASTLE_CLEAR_MARGIN + extra) <
      CASTLE.route.bandHalfWidth + CASTLE_CLEAR_MARGIN + extra ||
    Math.hypot(x, z) > WORLD.playableRadius - EDGE_MARGIN - extra
  );
}

function setColors(geo: THREE.BufferGeometry, color: THREE.Color): void {
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(arr, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

const TRUNK_COLOR = 0x6e4d35;
const LEAF_COLORS = [0x4f9a3a, 0x5aa43f, 0x3f8a3c, 0x6aab42, 0x7fb04a];
const TRUNK_SINK = 0.3;

interface TreeBuild {
  geometry: THREE.BufferGeometry;
  trunkRadius: number;
  trunkHeight: number;
}

/** Trunk plus 3-5 squashed, lumpy blobs merged into one vertex-coloured geometry (origin at ground level). */
function buildTree(rand: () => number): TreeBuild {
  const trunkHeight = 2.6 + rand() * 1.4;
  const trunkRadius = 0.28 + rand() * 0.14;
  const parts: THREE.BufferGeometry[] = [];

  const trunk = new THREE.CylinderGeometry(trunkRadius * 0.7, trunkRadius, trunkHeight + TRUNK_SINK, 8, 1, true);
  trunk.deleteAttribute('uv');
  trunk.translate(0, (trunkHeight - TRUNK_SINK) / 2, 0);
  setColors(trunk, new THREE.Color(TRUNK_COLOR));
  parts.push(trunk);

  const leaf = new THREE.Color(LEAF_COLORS[Math.floor(rand() * LEAF_COLORS.length)]);
  const blobs = 3 + Math.floor(rand() * 3);
  for (let b = 0; b < blobs; b++) {
    const radius = 1.3 + rand() * 0.9;
    const ph = [rand() * 6, rand() * 6, rand() * 6];
    const ox = b === 0 ? 0 : (rand() - 0.5) * 2.2;
    const oz = b === 0 ? 0 : (rand() - 0.5) * 2.2;
    const oy = trunkHeight + 0.6 + (b === 0 ? 0.4 : rand() * 1.2);
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 2);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      // Lumpy displacement as a pure function of position, so coincident vertices stay together.
      const d = 1 + 0.14 * Math.sin(3.1 * x + ph[0]) * Math.cos(2.7 * z + ph[1]) + 0.1 * Math.sin(3.7 * y + ph[2]);
      p.setXYZ(i, ox + x * d * radius, oy + y * d * radius * 0.78, oz + z * d * radius);
    }
    g = mergeVertices(g);
    g.computeVertexNormals();
    const tint = leaf.clone().multiplyScalar(0.9 + rand() * 0.2);
    setColors(g, tint);
    parts.push(g);
  }
  const geometry = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!geometry) throw new Error('tree geometry merge failed');
  return { geometry, trunkRadius, trunkHeight };
}

const ROCK_VARIANTS = 6;

/** Icosahedron with randomly pushed-out vertices, faceted. */
function buildRockGeometry(rand: () => number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 1);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const k = 0.75 + rand() * 0.5;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k);
  }
  g = g.toNonIndexed();
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

export interface Props {
  group: THREE.Group;
  colliders: PropCollider[];
  /** Per frame: drives the flower wind. */
  update(elapsed: number): void;
  /** Frees flower instance buffers; mesh geometries and materials are freed by the scene's traversal. */
  dispose(): void;
}

/** Trees, rocks and flower patches scattered deterministically from `seed`, with colliders for trees and rocks. */
export function createProps(heightAt: HeightFn, seed: number): Props {
  const group = new THREE.Group();
  group.name = 'props';
  const colliders: PropCollider[] = [];
  const rand = mulberry32(seed);
  const radius = WORLD.playableRadius;

  // Trees: one merged mesh each (trunk + foliage) plus its outline.
  const treeMat = createSeasonalPaintedMaterial('foliage', { vertexColors: true });
  const trees = scatterPoints(seed + 1, TREE_COUNT, radius, TREE_MIN_DIST, (x, z) => excluded(x, z));
  for (const t of trees) {
    const { geometry, trunkRadius, trunkHeight } = buildTree(rand);
    const y = heightAt(t.x, t.z);
    const mesh = new THREE.Mesh(geometry, treeMat);
    mesh.position.set(t.x, y, t.z);
    mesh.rotation.y = rand() * Math.PI * 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    addOutline(mesh, new THREE.Color(0x3f6a2c));
    group.add(mesh);
    const halfHeight = (trunkHeight + TRUNK_SINK) / 2;
    colliders.push({
      kind: 'cylinder',
      center: new THREE.Vector3(t.x, y - TRUNK_SINK + halfHeight, t.z),
      radius: trunkRadius,
      halfHeight,
    });
  }

  // Rocks: a few shared base shapes, each instance scaled and turned.
  const rockGeos = Array.from({ length: ROCK_VARIANTS }, () => buildRockGeometry(rand));
  const rockMat = createSeasonalPaintedMaterial('foliage', { color: 0xa9a496 });
  const rocks = scatterPoints(
    seed + 2,
    ROCK_COUNT,
    radius,
    ROCK_MIN_DIST,
    (x, z) => excluded(x, z) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < ROCK_TREE_CLEARANCE),
  );
  for (const r of rocks) {
    const geo = rockGeos[Math.floor(rand() * ROCK_VARIANTS)];
    const s = 0.5 + rand() * 1.1;
    const sx = s * (0.8 + rand() * 0.5);
    const sy = s * (0.6 + rand() * 0.5);
    const sz = s * (0.8 + rand() * 0.5);
    const rotY = rand() * Math.PI * 2;
    const y = heightAt(r.x, r.z) - 0.1 * sy;
    const mesh = new THREE.Mesh(geo, rockMat);
    mesh.position.set(r.x, y, r.z);
    mesh.rotation.y = rotY;
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    addOutline(mesh);
    group.add(mesh);
    const bb = geo.boundingBox!;
    // Slightly inside the visible hull so the box never feels invisible-wall-ish.
    const half = new THREE.Vector3(
      0.85 * ((bb.max.x - bb.min.x) / 2) * sx,
      0.85 * ((bb.max.y - bb.min.y) / 2) * sy,
      0.85 * ((bb.max.z - bb.min.z) / 2) * sz,
    );
    colliders.push({
      kind: 'box',
      center: new THREE.Vector3(r.x, y + ((bb.max.y + bb.min.y) / 2) * sy, r.z),
      halfExtents: half,
      rotationY: rotY,
    });
  }

  const patches = scatterPoints(
    seed + 3,
    FLOWERS.patches,
    radius,
    FLOWER_PATCH_MIN_DIST,
    (x, z) => excluded(x, z, FLOWER_EXTRA_CLEARANCE),
  );
  const flowers = createFlowers(heightAt, patches, seed + 4, { seasonal: true });
  group.add(flowers.group);

  return {
    group,
    colliders,
    update: (elapsed) => flowers.update(elapsed),
    dispose: () => flowers.dispose(),
  };
}
