import * as THREE from 'three';
import { PORTAL } from '../../config';
import { mulberry32 } from '../../core/random';
import { PieceCollector } from '../../render/meshUtil';
import { addOutline } from '../../render/outline';
import { createPaintedMaterial } from '../../render/painted';
import { SEASIDE_PALETTE, type SeasideHouse, type SeasideLayout } from './layout';

export const TERRAIN_SIZE = 160;
export const TERRAIN_SAMPLES = 65;

/** Builds the vertex-coloured coastal terrain mesh (cobble lane, plaza, grass cliffs, rocky headlands). */
export function buildSeasideTerrain(layout: SeasideLayout): THREE.Mesh {
  const segs = TERRAIN_SAMPLES - 1;
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  const cCobble = new THREE.Color(SEASIDE_PALETTE.cobble);
  const cQuay = new THREE.Color(0xd0c4ae);
  const cGrass = new THREE.Color(SEASIDE_PALETTE.grass);
  const cCliff = new THREE.Color(SEASIDE_PALETTE.cliff);
  const cSand = new THREE.Color(0x9a9176);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = layout.landHeightAt(x, z);
    pos.setY(i, y);

    // Estimate local slope for cliff colouring
    const hx = layout.landHeightAt(x + 1.0, z) - y;
    const hz = layout.landHeightAt(x, z + 1.0) - y;
    const slope = Math.hypot(hx, hz);

    const onLane = Math.abs(x) <= 5.4 && z >= 3.5 && z <= 27.2;
    const onPlaza = Math.abs(x) <= 17.0 && z >= -4.8 && z <= 4.5;
    const onQuay = Math.abs(x) <= 26.2 && z >= -12.2 && z <= -4.5;

    if (onQuay) {
      col.copy(cQuay);
    } else if (onLane || onPlaza) {
      // Subtle cobblestone tone variation
      const checker = ((Math.floor(x * 0.7) + Math.floor(z * 0.7)) & 1) === 0 ? 1.0 : 0.94;
      col.copy(cCobble).multiplyScalar(checker);
    } else if (y < 0.25) {
      col.copy(cSand);
    } else if (slope > 0.42 || y < 2.4) {
      col.copy(cCliff);
    } else {
      col.copy(cGrass);
    }
    col.toArray(colors, i * 3);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = createPaintedMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'seaside-terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Builds the stone quay seawall, flagstone pier, mooring bollards, and lane curbs as one merged mesh. */
export function buildSeasideQuayAndPier(layout: SeasideLayout): THREE.Mesh {
  const c = new PieceCollector();
  const STONE = SEASIDE_PALETTE.stone;
  const STONE_DARK = SEASIDE_PALETTE.stoneDark;
  const WOOD_DARK = SEASIDE_PALETTE.woodDark;
  const QUAY_Y = 1.4;

  // Quay esplanade crisp top surface & vertical seawall (z = -12..-5.8, x = -26.5..26.5)
  c.box(53.0, 3.8, 0.7, STONE_DARK, 0, QUAY_Y - 1.9, -12.05); // seawall face dropping below sea level
  c.box(53.0, 0.14, 0.5, 0xd8cdb8, 0, QUAY_Y - 0.03, -11.95); // pale stone coping along water edge
  c.box(53.0, 0.25, 6.2, 0xd0c4ae, 0, QUAY_Y - 0.13, -8.9); // quay flagstone slab

  // Quay seawall stone buttresses
  for (let x = -24; x <= 24; x += 6) {
    if (Math.abs(x) < 4) continue;
    c.box(0.85, 3.6, 0.55, STONE, x, QUAY_Y - 1.85, -12.45);
  }

  // Mooring bollards along the quay edge
  for (const bx of [-22, -16, -10, -5.5, 5.5, 10, 16, 22]) {
    c.cyl(0.16, 0.2, 0.56, WOOD_DARK, bx, QUAY_Y + 0.28, -11.65, 8);
    c.cyl(0.2, 0.18, 0.08, STONE_DARK, bx, QUAY_Y + 0.56, -11.65, 8);
  }

  // Stone pier extending into the bay (x = -3..3, z = -34..-12)
  c.box(6.0, 0.45, 22.2, 0xd0c4ae, 0, QUAY_Y - 0.225, -23.0); // pier deck
  c.box(0.32, 0.14, 22.2, 0xdcd2be, -2.84, QUAY_Y + 0.05, -23.0); // west curb
  c.box(0.32, 0.14, 22.2, 0xdcd2be, 2.84, QUAY_Y + 0.05, -23.0); // east curb
  c.box(6.0, 0.14, 0.32, 0xdcd2be, 0, QUAY_Y + 0.05, -33.84); // tip curb

  // Pier stone masonry foundation pillars dropping into sea
  for (let pz = -14; pz >= -33; pz -= 4.75) {
    c.box(5.6, 3.6, 1.5, STONE_DARK, 0, QUAY_Y - 2.0, pz);
  }
  c.box(5.4, 1.1, 21.8, STONE, 0, QUAY_Y - 0.9, -23.0); // upper apron

  // Pier bollards & wooden tip post
  for (const pz of [-16, -22, -28, -32.6]) {
    c.cyl(0.14, 0.17, 0.52, WOOD_DARK, -2.6, QUAY_Y + 0.26, pz, 8);
    c.cyl(0.14, 0.17, 0.52, WOOD_DARK, 2.6, QUAY_Y + 0.26, pz, 8);
  }

  // Low stone lane curbs flanking the descending cobblestone street (z = 6..22)
  for (let z = 6; z <= 22; z += 2.5) {
    const y = layout.heightAt(0, z);
    c.box(0.36, 0.34, 2.55, STONE, -4.35, y + 0.04, z);
    c.box(0.36, 0.34, 2.55, STONE, 4.35, y + 0.04, z);
  }

  return c.build('seaside-quay-pier', 0x5c5347);
}

/** Adds one house's pieces (in local coordinates, rotated by rotY and placed at center) into a PieceCollector. */
function addHousePieces(c: PieceCollector, h: SeasideHouse): void {
  const [cx, cy, cz] = h.center;
  const [w, height, d] = h.size;
  const ry = h.rotY;
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);

  const localBox = (
    bw: number, bh: number, bd: number, color: number,
    lx: number, ly: number, lz: number,
    lRotY = 0, lRotX = 0, lRotZ = 0,
  ) => {
    const wx = cx + lx * cos + lz * sin;
    const wz = cz - lx * sin + lz * cos;
    c.box(bw, bh, bd, color, wx, cy + ly, wz, ry + lRotY, lRotX, lRotZ);
  };

  const WINDOW_GLASS = 0x456078;
  const TRIM = SEASIDE_PALETTE.woodDark;
  const STONE = SEASIDE_PALETTE.stoneDark;
  const FLOWER_A = 0xd65a52;
  const FLOWER_B = 0xe8b948;
  const LEAF = 0x4d7a42;

  if (h.role === 'return-door') {
    // Blue return-door house: front facade at lz = -d/2 (z = 26.0) has a real doorway cutout
    const doorW = PORTAL.doorWidth;
    const doorH = PORTAL.doorHeight;
    const sideW = (w - doorW) / 2;
    const wallT = 0.3;

    // Foundation plinth split around doorway
    localBox(sideW, 2.2, d, STONE, -doorW / 2 - sideW / 2, -1.1, 0);
    localBox(sideW, 2.2, d, STONE, doorW / 2 + sideW / 2, -1.1, 0);
    localBox(doorW, 2.2, d - 1.5, STONE, 0, -1.1, 0.75);

    // Front wall around the doorway (lz = -d/2 + wallT/2)
    const fz = -d / 2 + wallT / 2;
    localBox(sideW, height, wallT, h.color, -doorW / 2 - sideW / 2, height / 2, fz);
    localBox(sideW, height, wallT, h.color, doorW / 2 + sideW / 2, height / 2, fz);
    localBox(doorW, height - doorH, wallT, h.color, 0, doorH + (height - doorH) / 2, fz);

    // Side & rear main body behind the vestibule (lz = -d/2 + 1.5 .. +d/2)
    const rearD = d - 1.5;
    localBox(w, height, rearD, h.color, 0, height / 2, d / 2 - rearD / 2);
    // Side walls flanking the vestibule depth (lz = -d/2 + wallT .. -d/2 + 1.5)
    const sideFrontD = 1.5 - wallT;
    localBox(sideW, height, sideFrontD, h.color, -doorW / 2 - sideW / 2, height / 2, -d / 2 + wallT + sideFrontD / 2);
    localBox(sideW, height, sideFrontD, h.color, doorW / 2 + sideW / 2, height / 2, -d / 2 + wallT + sideFrontD / 2);
    // Ceiling above vestibule
    localBox(doorW, height - doorH, sideFrontD, h.color, 0, doorH + (height - doorH) / 2, -d / 2 + wallT + sideFrontD / 2);

    // Ornate brass lintel header on the exterior matching the hall's magic door
    localBox(doorW + 0.34, 0.22, 0.2, SEASIDE_PALETTE.brass, 0, doorH + 0.12, -d / 2 - 0.06);
    localBox(0.18, doorH + 0.16, 0.2, SEASIDE_PALETTE.brass, -doorW / 2 - 0.09, (doorH + 0.16) / 2, -d / 2 - 0.06);
    localBox(0.18, doorH + 0.16, 0.2, SEASIDE_PALETTE.brass, doorW / 2 + 0.09, (doorH + 0.16) / 2, -d / 2 - 0.06);

    // Front windows flanking the door + upper storey windows with flower boxes
    for (const wx of [-2.4, 2.4]) {
      localBox(1.1, 1.25, 0.14, TRIM, wx, 1.65, -d / 2 - 0.04);
      localBox(0.9, 1.05, 0.16, WINDOW_GLASS, wx, 1.65, -d / 2 - 0.05);
      localBox(1.1, 1.25, 0.14, TRIM, wx, 4.35, -d / 2 - 0.04);
      localBox(0.9, 1.05, 0.16, WINDOW_GLASS, wx, 4.35, -d / 2 - 0.05);
      // Flower box under upper windows
      localBox(1.15, 0.24, 0.32, SEASIDE_PALETTE.wood, wx, 3.62, -d / 2 - 0.16);
      localBox(0.95, 0.14, 0.2, LEAF, wx, 3.8, -d / 2 - 0.16);
      localBox(0.18, 0.14, 0.16, FLOWER_A, wx - 0.28, 3.9, -d / 2 - 0.16);
      localBox(0.18, 0.14, 0.16, FLOWER_B, wx + 0.24, 3.9, -d / 2 - 0.16);
    }
    // Centre upper window above lintel
    localBox(1.1, 1.2, 0.14, TRIM, 0, 4.45, -d / 2 - 0.04);
    localBox(0.9, 1.0, 0.16, WINDOW_GLASS, 0, 4.45, -d / 2 - 0.05);
  } else {
    // Deep stone plinth so slope houses never float
    localBox(w + 0.15, 3.0, d + 0.15, STONE, 0, -1.5, 0);
    // Main stucco walls
    localBox(w, height, d, h.color, 0, height / 2, 0);

    // Windows on front (-Z) and street-facing sides (±X)
    const addWindow = (lx: number, ly: number, lz: number, faceX: boolean, flowerBox: boolean) => {
      if (faceX) {
        localBox(0.14, 1.15, 1.0, TRIM, lx, ly, lz);
        localBox(0.16, 0.95, 0.8, WINDOW_GLASS, lx, ly, lz);
        if (flowerBox) {
          const sx = lx > 0 ? 0.16 : -0.16;
          localBox(0.3, 0.22, 1.05, SEASIDE_PALETTE.wood, lx + sx, ly - 0.66, lz);
          localBox(0.2, 0.14, 0.85, LEAF, lx + sx, ly - 0.48, lz);
          localBox(0.16, 0.14, 0.16, FLOWER_A, lx + sx, ly - 0.38, lz - 0.24);
          localBox(0.16, 0.14, 0.16, FLOWER_B, lx + sx, ly - 0.38, lz + 0.22);
        }
      } else {
        localBox(1.0, 1.15, 0.14, TRIM, lx, ly, lz);
        localBox(0.8, 0.95, 0.16, WINDOW_GLASS, lx, ly, lz);
        if (flowerBox) {
          const sz = lz < 0 ? -0.16 : 0.16;
          localBox(1.05, 0.22, 0.3, SEASIDE_PALETTE.wood, lx, ly - 0.66, lz + sz);
          localBox(0.85, 0.14, 0.2, LEAF, lx, ly - 0.48, lz + sz);
          localBox(0.16, 0.14, 0.16, FLOWER_A, lx - 0.24, ly - 0.38, lz + sz);
          localBox(0.16, 0.14, 0.16, FLOWER_B, lx + 0.22, ly - 0.38, lz + sz);
        }
      }
    };

    // Front (-Z) windows
    addWindow(-w * 0.24, height - 1.5, -d / 2 - 0.04, false, true);
    addWindow(w * 0.24, height - 1.5, -d / 2 - 0.04, false, false);
    addWindow(-w * 0.24, 1.6, -d / 2 - 0.04, false, false);

    // Street-facing side wall (west houses face +X; east houses face -X)
    const sideSign = cx < 0 ? 1 : -1;
    const sx = sideSign * (w / 2 + 0.04);

    if (h.role === 'bakery') {
      // Bakery storefront facing +X onto the harbour plaza: arched wood door, wide display window, striped awning
      localBox(0.18, 2.25, 1.25, SEASIDE_PALETTE.wood, sx, 1.125, -1.2);
      localBox(0.16, 1.45, 2.2, TRIM, sx, 1.55, 1.25);
      localBox(0.18, 1.25, 2.0, 0xf2d89b, sx, 1.55, 1.25); // warm lit bakery display window
      // Terracotta & cream striped awning overhanging plaza
      localBox(1.5, 0.14, 5.4, SEASIDE_PALETTE.roofTerracotta, sx + 0.72, 2.85, 0.1, 0, 0, -0.26);
      localBox(1.52, 0.15, 0.9, SEASIDE_PALETTE.cream, sx + 0.72, 2.85, -1.5, 0, 0, -0.26);
      localBox(1.52, 0.15, 0.9, SEASIDE_PALETTE.cream, sx + 0.72, 2.85, 0.2, 0, 0, -0.26);
      localBox(1.52, 0.15, 0.9, SEASIDE_PALETTE.cream, sx + 0.72, 2.85, 1.9, 0, 0, -0.26);
      addWindow(sx, height - 1.2, -1.3, true, true);
      addWindow(sx, height - 1.2, 1.3, true, true);
    } else if (h.role === 'shutters') {
      // Shuttered cottage: leaves clean window recess on +X side at y = 2.7 (upper floor relative to downhill!) for Task 6 shutters
      localBox(0.18, 2.15, 1.1, SEASIDE_PALETTE.wood, sx, 1.08, -1.35);
      addWindow(sx, 2.75, 1.1, true, false); // Task 6 interactive shutters attach right here
      addWindow(sx, height - 1.35, -1.35, true, true);
    } else {
      // Regular street door + windows
      localBox(0.18, 2.15, 1.1, SEASIDE_PALETTE.wood, sx, 1.08, 0.9);
      addWindow(sx, 1.65, -1.25, true, false);
      addWindow(sx, height - 1.45, -1.25, true, true);
      addWindow(sx, height - 1.45, 1.25, true, false);
    }
  }

  // Pitched gable roof (2 overlapping sloped roof planes + gable fill + ridge cap)
  const roofPitch = 0.42;
  const roofRise = Math.tan(roofPitch) * (w * 0.5 + 0.45);
  const slopeLen = (w * 0.5 + 0.55) / Math.cos(roofPitch);
  const roofLenZ = d + 0.8;

  // Stepped gable fill triangles (simple clean tiered blocks under the roof pitch)
  localBox(w - 0.1, roofRise * 0.45, d - 0.08, h.color, 0, height + roofRise * 0.22, 0);
  localBox(w * 0.58, roofRise * 0.35, d - 0.1, h.color, 0, height + roofRise * 0.62, 0);

  // Two roof slopes
  localBox(slopeLen, 0.22, roofLenZ, h.roof, -w * 0.26, height + roofRise * 0.52, 0, 0, 0, roofPitch);
  localBox(slopeLen, 0.22, roofLenZ, h.roof, w * 0.26, height + roofRise * 0.52, 0, 0, 0, -roofPitch);
  // Roof ridge cap
  localBox(0.32, 0.24, roofLenZ + 0.08, SEASIDE_PALETTE.stoneDark, 0, height + roofRise + 0.05, 0);

  // Chimney
  const chimX = cx < 0 ? -w * 0.28 : w * 0.28;
  localBox(0.68, 1.5, 0.68, SEASIDE_PALETTE.stone, chimX, height + roofRise * 0.72 + 0.55, d * 0.18);
  localBox(0.84, 0.16, 0.84, SEASIDE_PALETTE.stoneDark, chimX, height + roofRise * 0.72 + 1.32, d * 0.18);
}

/** Builds one street-segment mesh ('north', 'west', or 'east') of the town houses with outline. */
export function buildSeasideHouseGroup(layout: SeasideLayout, segment: 'north' | 'west' | 'east'): THREE.Mesh {
  const c = new PieceCollector();
  for (const h of layout.houses) {
    const seg = h.center[2] > 23 ? 'north' : h.center[0] < 0 ? 'west' : 'east';
    if (seg === segment) addHousePieces(c, h);
  }
  return c.build(`seaside-houses-${segment}`, segment === 'north' ? 0x483f38 : 0x4d3f36);
}

/** Builds all 13 town houses merged into 3 street-segment meshes (north, west, east) with outlines. */
export function buildSeasideHouses(layout: SeasideLayout): THREE.Group {
  const group = new THREE.Group();
  group.name = 'seaside-houses';
  group.add(buildSeasideHouseGroup(layout, 'north'));
  group.add(buildSeasideHouseGroup(layout, 'west'));
  group.add(buildSeasideHouseGroup(layout, 'east'));
  return group;
}

/** Builds distant coastal landmarks (East Cape lighthouse, 3 distant islands, hillside cypresses). */
export function buildSeasideVista(layout: SeasideLayout, seed: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'seaside-vista';
  const rng = mulberry32(seed + 91);

  const c = new PieceCollector();

  // 1. East Cape Lighthouse (non-interactable landmark on eastern rocky headland)
  const lx = 42;
  const lz = -24;
  const ly = layout.landHeightAt(lx, lz) - 0.8;
  c.cyl(2.4, 2.8, 2.4, SEASIDE_PALETTE.stone, lx, ly + 1.2, lz, 12); // stone base
  c.cyl(1.85, 2.2, 4.5, 0xf2ece0, lx, ly + 4.65, lz, 12); // lower white tower
  c.cyl(1.68, 1.85, 2.4, SEASIDE_PALETTE.roofTerracotta, lx, ly + 8.1, lz, 12); // red stripe 1
  c.cyl(1.48, 1.68, 3.4, 0xf2ece0, lx, ly + 11.0, lz, 12); // mid white tower
  c.cyl(1.36, 1.48, 2.0, SEASIDE_PALETTE.roofTerracotta, lx, ly + 13.7, lz, 12); // red stripe 2
  c.cyl(1.9, 1.5, 0.5, SEASIDE_PALETTE.stoneDark, lx, ly + 14.95, lz, 12); // gallery deck
  c.cyl(1.15, 1.2, 1.8, 0xffe8a8, lx, ly + 16.1, lz, 10); // warm lantern room
  c.cone(1.55, 2.1, 0x4d7e73, lx, ly + 18.05, lz, 10); // copper roof cap
  // Small keeper's cottage beside lighthouse
  c.box(4.6, 2.8, 3.6, 0xefe3cb, lx + 4.4, ly + 1.4, lz + 1.2, -0.2);
  c.box(5.0, 0.9, 4.0, SEASIDE_PALETTE.roofTerracotta, lx + 4.4, ly + 3.2, lz + 1.2, -0.2);

  // 2. Coastal cypress & pine trees along the cliffs & north hillside (non-blocking)
  const treeSpots: Array<[number, number]> = [
    [-32, 16], [-36, 6], [-34, -8], [-39, -18], [-29, 26],
    [32, 18], [35, 8], [33, -6], [37, -14], [29, 25],
    [-16, 36], [-6, 38], [8, 37], [18, 35], [-24, 34], [24, 34],
  ];
  for (const [tx, tz] of treeSpots) {
    const ty = layout.landHeightAt(tx, tz) - 0.3;
    const scale = 0.85 + rng() * 0.5;
    const h = 5.2 * scale;
    c.cyl(0.22 * scale, 0.3 * scale, 1.6 * scale, SEASIDE_PALETTE.woodDark, tx, ty + 0.8 * scale, tz, 6);
    c.cone(1.25 * scale, h, rng() > 0.4 ? 0x446b42 : 0x547c48, tx, ty + 1.4 * scale + h * 0.5, tz, 7);
  }

  const vistaMesh = c.build('seaside-landmarks', 0x43494a);
  vistaMesh.frustumCulled = false;
  group.add(vistaMesh);

  // 3. Three distant coastal island silhouettes out in the bay (no outline, frustumCulled = false)
  const islands = new PieceCollector();
  const islandSpecs: Array<{ x: number; z: number; r: number; h: number; color: number }> = [
    { x: -115, z: -175, r: 44, h: 22, color: 0x6f8f96 },
    { x: 28, z: -245, r: 58, h: 28, color: 0x7b98a0 },
    { x: 165, z: -195, r: 48, h: 24, color: 0x74929a },
  ];
  for (const isl of islandSpecs) {
    islands.cone(isl.r, isl.h, isl.color, isl.x, isl.h * 0.42 - 2.0, isl.z, 10);
    islands.cone(isl.r * 0.65, isl.h * 0.72, isl.color, isl.x + isl.r * 0.42, isl.h * 0.3 - 2.0, isl.z + 8, 9);
  }
  const islandMesh = islands.build('seaside-islands', undefined, false);
  islandMesh.frustumCulled = false;
  islandMesh.receiveShadow = false;
  group.add(islandMesh);

  return group;
}

/** Builds the teal lintel gem mounted above the blue house's return door. */
export function buildReturnDoorGem(layout: SeasideLayout): THREE.Mesh {
  const [rx, ry, rz] = layout.returnDoor.position;
  const mat = new THREE.MeshBasicMaterial({ color: SEASIDE_PALETTE.gemTeal });
  const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), mat);
  mesh.name = 'return-door-gem';
  // Clear of the frame (lintel top at doorHeight + 0.12) and just proud of the facade, so no tip shows in the doorway.
  mesh.position.set(rx, ry + PORTAL.doorHeight + 0.32, rz - PORTAL.wallDepth - 0.06);
  return mesh;
}

/** Adds coastal terrain heightfield to `physics`. */
export function populateSeasideHeightfield(layout: SeasideLayout, physics: {
  addHeightfield(heights: Float32Array, samples: number, size: number): void;
}): void {
  const samples = TERRAIN_SAMPLES;
  const size = TERRAIN_SIZE;
  const heights = new Float32Array(samples * samples);
  const cell = size / (samples - 1);
  // Rapier column-major: k = i * samples + j (i -> x, j -> z)
  for (let i = 0; i < samples; i++) {
    const x = -size / 2 + i * cell;
    for (let j = 0; j < samples; j++) {
      const z = -size / 2 + j * cell;
      heights[i * samples + j] = layout.landHeightAt(x, z);
    }
  }
  physics.addHeightfield(heights, samples, size);
}

/** Adds all static layout box colliders + boundary wall to `physics`. */
export function populateSeasideColliders(layout: SeasideLayout, physics: {
  addBox(c: THREE.Vector3Like, h: THREE.Vector3Like, rotY?: number, tiltX?: number): void;
  addBoundaryWall(radius: number, height: number, segments?: number): void;
}): void {
  for (const box of layout.colliders) {
    physics.addBox(
      { x: box.center[0], y: box.center[1], z: box.center[2] },
      { x: box.size[0] / 2, y: box.size[1] / 2, z: box.size[2] / 2 },
      box.rotY ?? 0,
      box.tiltX ?? 0,
    );
  }

  physics.addBoundaryWall(65, 40);
}

/** Ensures every mesh inside `obj` has frustumCulled = false (safe under oblique portal projection). */
export function disableFrustumCulling(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    o.frustumCulled = false;
  });
}

/** Convenience helper to add decorative outlines only when desired. */
export function withOutline(mesh: THREE.Mesh, hex: number): THREE.Mesh {
  addOutline(mesh, new THREE.Color(hex));
  return mesh;
}
