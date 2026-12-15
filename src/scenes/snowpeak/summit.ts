import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CASTLE, PORTAL } from '../../config';
import { mulberry32 } from '../../core/random';
import { PieceCollector } from '../../render/meshUtil';
import { createPaintedMaterial } from '../../render/painted';
import { buildHeightMesh } from '../world/terrain';
import type { SnowpeakLayout } from './layout';

/**
 * 220 x 220 m reaches well down the cliff walls beneath cloudSeaY (-42), so the cloud sea hides the mesh skirt.
 * 97 prime cells (~2.268 m each) keep every rational coordinate off Rapier heightfield cell edges while staying fast.
 */
export const TERRAIN_SIZE = 220;
export const TERRAIN_SAMPLES = 98;

/**
 * Snow albedo: a near-neutral, very slightly warm white (linear luminance 0.44). Under the 4.2 warm sun in the toon
 * ramp's top band plus the 0.8 hemisphere fill (irradiance / pi about 1.43) sun-facing snow lands at about 0.62 linear
 * luminance, under the 0.85 bloom threshold; flanks turned from the low sun fall into the ramp's middle band, where the
 * painted material's blue-lavender shadow tint and the blue sky fill make them clearly cool.
 */
export const SNOW_COLOR = 0xb3b0ab;

const PALETTE = {
  snow: SNOW_COLOR,
  snowDrift: 0xafb1b6,
  snowTrail: 0xa7a6a6,
  rockLight: 0x737b89,
  rockDark: 0x5c6472,
  stoneWall: 0x7a7977,
  stoneQuoin: 0x616368,
  timber: 0x6b4b35,
  timberDark: 0x4e3524,
  deck: 0x7c5b3f,
  deckSeam: 0x4b3423,
  peakRock: 0x4b5364,
  peakSnow: 0xc2c3c6,
};

/** Warm lamplight behind the mountain hut windows: softly above the 0.85 bloom threshold. */
const WINDOW_GLOW = new THREE.Color(0xffc27a).multiplyScalar(CASTLE.windowGlow);

/** Ridge terrain: sunlit snow across the walkable spine, faint packed trail, slate-grey granite on outcrops and cliffs. */
export function buildSnowpeakTerrain(layout: SnowpeakLayout): THREE.Mesh {
  const snow = new THREE.Color(PALETTE.snow);
  const snowDrift = new THREE.Color(PALETTE.snowDrift);
  const trail = new THREE.Color(PALETTE.snowTrail);
  const rockLight = new THREE.Color(PALETTE.rockLight);
  const rockDark = new THREE.Color(PALETTE.rockDark);
  const col = new THREE.Color();
  const trailTop = layout.hut.deck.min.z - 0.1;
  const trailBottom = layout.summit[2] + 0.5;

  return buildHeightMesh({
    heightAt: layout.landHeightAt,
    size: TERRAIN_SIZE,
    samples: TERRAIN_SAMPLES,
    name: 'snowpeak-terrain',
    colorAt(x, z, _y, slope) {
      // Steep cliff faces plunging into the sea of clouds: craggy slate and granite streaked with snow shelves.
      if (slope > 0.62) {
        const band = 0.5 + 0.5 * Math.sin(x * 0.23 + z * 0.19);
        return col.copy(rockDark).lerp(rockLight, band);
      }
      if (slope > 0.44) {
        const t = (slope - 0.44) / 0.18;
        return col.copy(snowDrift).lerp(rockLight, t);
      }
      // Bare rock outcrop aprons.
      for (const r of layout.rocks) {
        const dx = x - r.x;
        const dz = z - r.z;
        const reach = r.radius * 1.15;
        if (dx * dx + dz * dz < reach * reach) return rockLight;
      }
      // Subtle winding footpath hint between the hut deck and the summit bell frame.
      if (z < trailTop && z > trailBottom && Math.abs(x - trailX(z)) < 1.35) {
        return trail;
      }
      const patch = 0.5 + 0.5 * Math.sin(x * 0.14) * Math.cos(z * 0.12);
      return col.copy(snow).lerp(snowDrift, patch * 0.55);
    },
  });
}

/** The winding trail's centre line at z: it wanders 1.6 m either side of the ridge's spine (x = 0). */
function trailX(z: number): number {
  return 1.6 * Math.sin((52 - z) * 0.07);
}

/** A triangular prism (gable end) of half-width hw and height h, base at y = 0, extruded `depth` along Z. */
function gablePrism(hw: number, h: number, depth: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, depth, 3);
  g.rotateX(-Math.PI / 2);
  g.scale(hw / (Math.sqrt(3) / 2), h / 1.5, 1);
  g.translate(0, h / 3, 0);
  return g;
}

/** Stone-and-timber mountain refuge hut with a snow-blanketed roof, warm windows, front wooden deck and flag pole. */
export function buildHut(layout: SnowpeakLayout): THREE.Group {
  const group = new THREE.Group();
  group.name = 'snowpeak-hut';
  const c = new PieceCollector();

  const [cx, , cz] = layout.hut.center;
  const [width, wh, depth] = layout.hut.size;
  const x0 = cx - width / 2;
  const x1 = cx + width / 2;
  const z0 = cz - depth / 2; // doorZ - PORTAL.wallDepth
  const z1 = cz + depth / 2;
  const fy = 0;
  const doorZ = layout.returnDoor.position[2];
  const W = PORTAL.doorWidth;
  const H = PORTAL.doorHeight;
  const alcoveZ = doorZ + 1.5;

  // Stone foundation & masonry walls split cleanly around the return door alcove (just like Starlake's boathouse).
  const sideW = (width - W) / 2;
  c.box(sideW + 0.16, 1.1, depth + 0.28, PALETTE.stoneQuoin, x0 + sideW / 2 - 0.08, fy - 0.45, cz);
  c.box(sideW + 0.16, 1.1, depth + 0.28, PALETTE.stoneQuoin, x1 - sideW / 2 + 0.08, fy - 0.45, cz);
  c.box(W, 1.1, z1 + 0.14 - alcoveZ, PALETTE.stoneQuoin, cx, fy - 0.45, (alcoveZ + z1 + 0.14) / 2);

  c.box(sideW, wh, depth, PALETTE.stoneWall, x0 + sideW / 2, fy + wh / 2, cz);
  c.box(sideW, wh, depth, PALETTE.stoneWall, x1 - sideW / 2, fy + wh / 2, cz);
  c.box(W, wh, z1 - alcoveZ, PALETTE.stoneWall, cx, fy + wh / 2, (alcoveZ + z1) / 2);
  c.box(W, wh - H, alcoveZ - z0, PALETTE.stoneWall, cx, fy + H + (wh - H) / 2, (z0 + alcoveZ) / 2);

  // Corner stone quoins and heavy timber wall-plate beams.
  for (const [qx, qz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
    for (let k = 0; k < 5; k++) {
      const qw = k % 2 === 0 ? 0.36 : 0.26;
      c.box(qw, 0.52, qw, PALETTE.stoneQuoin, qx, fy + 0.32 + k * 0.62, qz);
    }
  }
  c.box(width + 0.24, 0.2, depth + 0.24, PALETTE.timberDark, cx, fy + wh - 0.06, cz);

  // Pitched timber gable roof + thick winter snow blanket resting on top.
  const pitch = 0.5;
  const over = 0.48;
  const halfSpan = width / 2 + over;
  const rise = Math.tan(pitch) * halfSpan;
  const slopeLen = halfSpan / Math.cos(pitch);
  const roofTop = fy + wh;
  const apex = Math.tan(pitch) * (width / 2);
  const slopeY = roofTop + apex - rise / 2 + 0.09;

  c.add(gablePrism(width / 2, apex, depth + 0.08), PALETTE.timber, cx, roofTop, cz);
  c.box(slopeLen, 0.18, depth + 0.9, PALETTE.timberDark, cx - halfSpan / 2, slopeY, cz, 0, 0, pitch);
  c.box(slopeLen, 0.18, depth + 0.9, PALETTE.timberDark, cx + halfSpan / 2, slopeY, cz, 0, 0, -pitch);

  // Snow blanket covering both roof slopes and a soft rounded snow ridge cap.
  c.box(slopeLen + 0.12, 0.24, depth + 0.98, PALETTE.snow, cx - halfSpan / 2, slopeY + 0.18, cz, 0, 0, pitch);
  c.box(slopeLen + 0.12, 0.24, depth + 0.98, PALETTE.snow, cx + halfSpan / 2, slopeY + 0.18, cz, 0, 0, -pitch);
  c.cyl(0.24, 0.24, depth + 0.96, PALETTE.snow, cx, roofTop + apex + 0.24, cz, 8, Math.PI / 2, 0);

  // Stone chimney with a ring of snow on its rim.
  const chimX = x0 + 1.35;
  const chimZ = z1 - 1.4;
  c.box(0.85, 2.2, 0.85, PALETTE.stoneQuoin, chimX, roofTop + 1.35, chimZ);
  c.box(1.02, 0.18, 1.02, PALETTE.stoneWall, chimX, roofTop + 2.5, chimZ);
  c.box(0.96, 0.12, 0.96, PALETTE.snow, chimX, roofTop + 2.64, chimZ);

  // Warm windows (frames in PieceCollector, glowing glass merged into one unlit mesh).
  const panes: Array<[number, number, number, number, number, 'x' | 'z']> = [
    [cx - 2.25, fy + 1.65, z0, 0.82, 0.86, 'z'],
    [cx + 2.25, fy + 1.65, z0, 0.82, 0.86, 'z'],
    [x0, fy + 1.65, cz, 0.86, 0.82, 'x'],
    [x1, fy + 1.65, cz, 0.86, 0.82, 'x'],
  ];
  const glass: THREE.BufferGeometry[] = [];
  for (const [px, py, pz, pw, ph, axis] of panes) {
    if (axis === 'z') {
      c.box(pw + 0.22, ph + 0.22, 0.12, PALETTE.timberDark, px, py, pz - 0.06);
      c.box(pw + 0.32, 0.1, 0.22, PALETTE.timber, px, py - ph / 2 - 0.11, pz - 0.1);
      c.box(0.05, ph, 0.04, PALETTE.timberDark, px, py, pz - 0.15);
      c.box(pw, 0.05, 0.04, PALETTE.timberDark, px, py, pz - 0.15);
      glass.push(new THREE.BoxGeometry(pw, ph, 0.04).translate(px, py, pz - 0.11));
    } else {
      const s = Math.sign(px - cx);
      c.box(0.12, ph + 0.22, pw + 0.22, PALETTE.timberDark, px + s * 0.06, py, pz);
      c.box(0.04, ph, 0.05, PALETTE.timberDark, px + s * 0.15, py, pz);
      c.box(0.04, 0.05, pw, PALETTE.timberDark, px + s * 0.15, py, pz);
      glass.push(new THREE.BoxGeometry(0.04, ph, pw).translate(px + s * 0.11, py, pz));
    }
  }

  // Front wooden deck (hut.deck): top flush at y = 0, plank seams, side beams and corner support posts.
  const { deck } = layout.hut;
  const dw = deck.max.x - deck.min.x;
  const dd = deck.max.z - deck.min.z;
  const dcx = (deck.min.x + deck.max.x) / 2;
  const dcz = (deck.min.z + deck.max.z) / 2;
  c.box(dw, 0.16, dd, PALETTE.deck, dcx, -0.08, dcz);
  c.box(dw + 0.08, 0.22, 0.14, PALETTE.timberDark, dcx, -0.11, deck.min.z + 0.05);
  for (let z = deck.min.z + 0.45; z < deck.max.z - 0.15; z += 0.48) {
    c.box(dw - 0.08, 0.015, 0.035, PALETTE.deckSeam, dcx, 0.002, z);
  }
  for (const sx of [-1, 1]) {
    c.box(0.14, 0.22, dd, PALETTE.timberDark, sx * (dw / 2 - 0.05), -0.11, dcz);
    for (const pz of [deck.min.z + 0.2, dcz, deck.max.z - 0.25]) {
      c.cyl(0.11, 0.12, 0.55, PALETTE.timberDark, sx * (dw / 2 - 0.12), -0.28, pz, 7);
    }
  }

  // Weathered timber pole anchoring the hut's prayer-flag lines.
  const [fx, fyPole, fz] = layout.hutFlagPole;
  c.cyl(0.08, 0.11, 3.3, PALETTE.timberDark, fx, fyPole + 1.55, fz, 8);
  c.sphere(0.12, PALETTE.timber, fx, fyPole + 3.24, fz, 8);
  c.cyl(0.32, 0.42, 0.35, PALETTE.stoneQuoin, fx, fyPole + 0.1, fz, 7);

  group.add(c.build('snowpeak-hut-shell', 0x3b2c22));

  const winGeo = mergeGeometries(glass, false);
  for (const g of glass) g.dispose();
  if (!winGeo) throw new Error('snowpeak: failed to merge hut windows');
  const windows = new THREE.Mesh(winGeo, new THREE.MeshBasicMaterial({ color: WINDOW_GLOW }));
  windows.name = 'snowpeak-hut-windows';
  group.add(windows);

  return group;
}

/** Summit wooden bell frame and the four corner tie-off posts around the crown. */
export function buildSummitFrame(layout: SnowpeakLayout): THREE.Mesh {
  const c = new PieceCollector();
  const [sx, sy, sz] = layout.summit;

  for (const s of [-1, 1]) {
    const px = sx + s * 1.15;
    const py = layout.heightAt(px, sz);
    c.box(0.56, 0.42, 0.56, PALETTE.stoneQuoin, px, py + 0.12, sz);
    c.cyl(0.13, 0.15, 2.95, PALETTE.timberDark, px, py + 1.55, sz, 8);
    c.box(0.65, 0.12, 0.12, PALETTE.timber, sx + s * 0.82, sy + 2.45, sz, 0, 0, -s * 0.68);
  }
  c.box(3.1, 0.22, 0.26, PALETTE.timberDark, sx, sy + 2.82, sz);
  c.box(2.7, 0.14, 0.18, PALETTE.timber, sx, sy + 2.64, sz);
  c.box(3.16, 0.14, 0.3, PALETTE.snow, sx, sy + 2.98, sz);

  for (const [ox, oz] of [[-4.2, -3.8], [4.2, -3.8], [-4.2, 3.8], [4.2, 3.8]] as const) {
    const tx = sx + ox;
    const tz = sz + oz;
    const ty = layout.heightAt(tx, tz);
    c.cyl(0.08, 0.1, 1.85, PALETTE.timberDark, tx, ty + 0.85, tz, 7);
    c.cyl(0.26, 0.34, 0.28, PALETTE.stoneQuoin, tx, ty + 0.08, tz, 6);
  }

  return c.build('snowpeak-summit-frame', 0x3b2c22);
}

/** Bare granite outcrops breaking through the snow along the ridge shoulders and overlook boundary stones. */
export function buildRidgeRocks(layout: SnowpeakLayout): THREE.Mesh {
  const c = new PieceCollector();
  const rng = mulberry32(4819);
  for (const r of layout.rocks) {
    const gy = layout.landHeightAt(r.x, r.z);
    const main = new THREE.DodecahedronGeometry(r.radius * 0.78, 0);
    main.scale(1.15, r.height / (r.radius * 0.85), 0.92);
    c.add(main, PALETTE.rockDark, r.x, gy + r.height * 0.32, r.z, r.rotY, 0.12, -0.08);

    const sub = new THREE.DodecahedronGeometry(r.radius * 0.52, 0);
    sub.scale(1.1, 0.68, 0.95);
    const a = r.rotY + 1.1;
    c.add(
      sub,
      PALETTE.rockLight,
      r.x + Math.cos(a) * r.radius * 0.48,
      gy + r.height * 0.18,
      r.z + Math.sin(a) * r.radius * 0.48,
      a,
      -0.1,
      0.14,
    );

    // A dusting of snow perched on the upper shelf of each outcrop.
    const cap = new THREE.SphereGeometry(r.radius * 0.42, 7, 5);
    cap.scale(1.1, 0.26, 0.85);
    c.add(cap, PALETTE.snow, r.x - 0.1, gy + r.height * 0.68, r.z + 0.08, r.rotY);
  }

  // Low weathered boundary stones along the south overlook and western ledge, plus wooden trail-marker stakes
  // lining the winding ascent so the ridge has clear foreground-to-summit depth cues.
  const [, , summitZ] = layout.summit;
  for (let i = -3; i <= 3; i++) {
    const mx = i * 1.65;
    const mz = summitZ - 7.8 + Math.abs(i) * 0.22;
    const my = layout.landHeightAt(mx, mz);
    const g = new THREE.DodecahedronGeometry(0.32 + rng() * 0.12, 0);
    g.scale(1.2, 0.65, 0.85);
    c.add(g, i % 2 === 0 ? PALETTE.rockDark : PALETTE.rockLight, mx, my + 0.14, mz, rng() * 3);
  }
  // The western ledge: a short row of stones just past the ledge walk's end, across its outward direction.
  const ledge = layout.paths.ledge;
  const [lx, , lz] = ledge[ledge.length - 1];
  const out = Math.atan2(lz, lx);
  for (let i = -2; i <= 2; i++) {
    const mx = lx + Math.cos(out) * 3.2 - Math.sin(out) * i * 1.6 + Math.abs(i) * 0.25 * Math.cos(out);
    const mz = lz + Math.sin(out) * 3.2 + Math.cos(out) * i * 1.6 + Math.abs(i) * 0.25 * Math.sin(out);
    const my = layout.landHeightAt(mx, mz);
    const g = new THREE.DodecahedronGeometry(0.3 + rng() * 0.1, 0);
    g.scale(0.85, 0.65, 1.2);
    c.add(g, PALETTE.rockDark, mx, my + 0.13, mz, rng() * 3);
  }
  const markerZs = [44, 30, 16, 2, -12, -26, -40];
  for (let i = 0; i < markerZs.length; i++) {
    const mz = markerZs[i];
    const side = i % 2 === 0 ? -1 : 1;
    const mx = trailX(mz) + side * 2.1;
    const my = layout.landHeightAt(mx, mz);
    const lean = (rng() - 0.5) * 0.08;
    c.cyl(0.045, 0.055, 1.05, PALETTE.timberDark, mx, my + 0.46, mz, 6, lean, -lean);
    c.cyl(0.052, 0.052, 0.14, 0xb85a48, mx, my + 0.86, mz, 6, lean, -lean);
  }

  return c.build('snowpeak-summit-rocks', 0x383e4a);
}

/** Distant snow-capped alpine peaks piercing up through the sea of clouds, merged into one mesh and softened by fog. */
export function buildDistantPeaks(layout: SnowpeakLayout, seed: number): THREE.Mesh {
  const rng = mulberry32(seed + 97);
  const pieces: THREE.BufferGeometry[] = [];
  const rockCol = new THREE.Color(PALETTE.peakRock);
  const snowCol = new THREE.Color(PALETTE.peakSnow);
  const tmp = new THREE.Color();

  const addPeak = (px: number, pz: number, baseR: number, height: number, rotY: number): void => {
    const baseY = layout.cloudSeaY - 24;
    const g = new THREE.ConeGeometry(baseR, height, 7, 5);
    g.rotateY(rotY);
    const pos = g.getAttribute('position');
    // Jitter mid-ring vertices slightly so each peak has faceted alpine ridges rather than a plain cone.
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const frac = (vy + height / 2) / height; // 0 at base, 1 at summit
      if (frac > 0.05 && frac < 0.96) {
        const j = 0.85 + 0.3 * Math.sin(vx * 0.07 + vz * 0.05 + rotY * 3);
        pos.setX(i, vx * j);
        pos.setZ(i, vz * j);
      }
    }
    g.translate(px, baseY + height / 2, pz);
    g.deleteAttribute('uv');
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (nonIdx !== g) g.dispose();
    nonIdx.computeVertexNormals();

    const pAttr = nonIdx.getAttribute('position');
    const colors = new Float32Array(pAttr.count * 3);
    // Rock flanks rising out of the cloud sea, snow over the upper half of what shows above it.
    const snowLine = layout.cloudSeaY + (height - 24) * 0.45;
    for (let i = 0; i < pAttr.count; i++) {
      const vx = pAttr.getX(i);
      const vy = pAttr.getY(i);
      const vz = pAttr.getZ(i);
      const jag = 9 * Math.sin(vx * 0.045 + vz * 0.038);
      const t = THREE.MathUtils.smoothstep(vy + jag, snowLine - 5, snowLine + 5);
      tmp.copy(rockCol).lerp(snowCol, t);
      tmp.toArray(colors, i * 3);
    }
    nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(nonIdx);
  };

  // Far out (380-680 m, into the fog) and modest: the tops stand about 45-135 m above the cloud sea, so from the
  // ridge they poke out of it a few degrees above or below the eye instead of walling the view in.
  const count = 14;
  for (let i = 0; i < count; i++) {
    const az = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.2;
    const dist = 380 + rng() * 300;
    const px = Math.cos(az) * dist;
    const pz = Math.sin(az) * dist;
    // Peaks in the southern semicircle (pz < 0) rise taller so a sweeping alpine range crowns the summit vista.
    const southBoost = pz < 0 ? 30 * (-pz / dist) : 0;
    const height = 70 + rng() * 60 + southBoost;
    const baseR = height * 0.7 + rng() * 25;
    const rot = rng() * Math.PI * 2;
    addPeak(px, pz, baseR, height, rot);
    if (i % 2 === 0) {
      const off = baseR * 0.62;
      addPeak(
        px + Math.cos(az + 1.25) * off,
        pz + Math.sin(az + 1.25) * off,
        baseR * 0.68,
        height * 0.76,
        rot + 0.9,
      );
    }
  }

  const merged = mergeGeometries(pieces, false);
  for (const p of pieces) p.dispose();
  if (!merged) throw new Error('snowpeak: failed to merge distant peaks');

  const mesh = new THREE.Mesh(merged, createPaintedMaterial({ vertexColors: true }));
  mesh.name = 'snowpeak-distant-peaks';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}
