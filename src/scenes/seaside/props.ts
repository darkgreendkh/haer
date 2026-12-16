import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cue } from '../../audio/cue';
import { SEASIDE } from '../../config';
import { windUniforms } from '../../core/WindField';
import type { Interactable } from '../../interact/Interactable';
import { Swing, Toggle } from '../../interact/behaviours';
import { buildWoodenBench, createSeat, type SeatSpec } from '../../player/Seat';
import { disposeObject3D } from '../../render/dispose';
import { PieceCollector, ownedMesh } from '../../render/meshUtil';
import { createPaintedMaterial } from '../../render/painted';
import type { RoomBuild } from '../RoomBuild';
import type { Box } from '../interior/layout';
import { SEASIDE_PALETTE, type SeasideLayout } from './layout';

const LANTERN_OFF = 0x9c7b52;
const LANTERN_ON = 0xffe48f;
const GULL_RETURN_START = 8.0;
const GULL_LAND_DURATION = 1.6;
const GULL_STAGGER = 0.25;
const GULL_ASCEND_DURATION = 1.4;
const RIPPLE_DURATION = 1.5;

/** Builds a stylized seagull geometry with vertex colours and an `aWing` attribute (0 on body, |x| on wingtips). */
function createGullGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const col = new THREE.Color();

  const pushPart = (
    raw: THREE.BufferGeometry,
    hex: number,
    tx: number, ty: number, tz: number,
    rx = 0, ry = 0, rz = 0,
    isWing = false,
  ) => {
    raw.deleteAttribute('uv');
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(tx, ty, tz),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      new THREE.Vector3(1, 1, 1),
    );
    g.applyMatrix4(m);
    const pos = g.getAttribute('position');
    const count = pos.count;
    const colors = new Float32Array(count * 3);
    const wings = new Float32Array(count);
    col.setHex(hex);
    for (let i = 0; i < count; i++) {
      col.toArray(colors, i * 3);
      wings[i] = isWing ? Math.max(0, Math.abs(pos.getX(i)) - 0.08) : 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('aWing', new THREE.BufferAttribute(wings, 1));
    parts.push(g);
  };

  // Fuselage, head, tail, beak (pointing along -Z = forward)
  pushPart(new THREE.BoxGeometry(0.18, 0.16, 0.42), 0xf6f4ee, 0, 0.08, 0);
  pushPart(new THREE.BoxGeometry(0.14, 0.14, 0.16), 0xf6f4ee, 0, 0.17, -0.22);
  pushPart(new THREE.BoxGeometry(0.16, 0.05, 0.18), 0x454d58, 0, 0.1, 0.28, 0.15);
  pushPart(new THREE.ConeGeometry(0.035, 0.14, 5), 0xe68b30, 0, 0.16, -0.35, -Math.PI / 2);

  // Swept left & right wings (tip dark grey, inner wing white-grey)
  pushPart(new THREE.BoxGeometry(0.46, 0.035, 0.18), 0xe8e8e4, -0.3, 0.12, -0.02, 0, 0.18, 0.08, true);
  pushPart(new THREE.BoxGeometry(0.46, 0.035, 0.18), 0xe8e8e4, 0.3, 0.12, -0.02, 0, -0.18, -0.08, true);
  pushPart(new THREE.BoxGeometry(0.28, 0.03, 0.13), 0x4b5563, -0.62, 0.14, 0.05, 0, 0.32, -0.08, true);
  pushPart(new THREE.BoxGeometry(0.28, 0.03, 0.13), 0x4b5563, 0.62, 0.14, 0.05, 0, -0.32, 0.08, true);

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('Failed to merge seagull geometry');
  merged.computeVertexNormals();
  return merged;
}

/** Creates a painted toon material with vertex-shader wing flapping driven by `aWing` and per-instance `aFlap`. */
function createGullMaterial(uTime: { value: number }): THREE.MeshToonMaterial {
  const mat = createPaintedMaterial({ vertexColors: true });
  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prevCompile(shader, renderer);
    shader.uniforms.uGullTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uGullTime;
        attribute float aWing;
        attribute vec2 aFlap;
        `,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        transformed.y += sin(uGullTime * 11.0 + aFlap.y) * aFlap.x * aWing;
        `,
      );
  };
  mat.customProgramCacheKey = () => 'painted-gulls';
  return mat;
}

/** Builds the non-interactable coastal harbour clutter (crates, barrels, nets, benches, pots, posts). */
export function buildSeasideClutter(layout: SeasideLayout): THREE.Mesh {
  const WOOD = SEASIDE_PALETTE.wood;
  const DARK_WOOD = SEASIDE_PALETTE.woodDark;
  const STONE = SEASIDE_PALETTE.stone;
  const ROPE = 0xc9b086;
  const NET = 0x5c736b;
  const TERRACOTTA = 0xc26546;
  const LEAF = 0x568046;
  const QUAY_Y = 1.4;
  const PLAZA_Y = 1.6;

  const clutter = new PieceCollector();

  // Crates & barrels near quay west and east sides
  clutter.box(0.85, 0.72, 0.75, WOOD, -13.5, QUAY_Y + 0.36, -9.8, 0.18);
  clutter.box(0.65, 0.56, 0.65, 0x926842, -14.2, QUAY_Y + 0.28, -10.5, -0.22);
  clutter.box(0.55, 0.48, 0.55, WOOD, -13.6, QUAY_Y + 0.96, -9.85, 0.42);
  clutter.cyl(0.32, 0.34, 0.82, DARK_WOOD, -12.4, QUAY_Y + 0.41, -10.2, 8);
  clutter.cyl(0.3, 0.32, 0.78, WOOD, 13.8, QUAY_Y + 0.39, -10.1, 8);
  clutter.cyl(0.31, 0.33, 0.82, DARK_WOOD, 14.55, QUAY_Y + 0.41, -10.35, 8);
  clutter.box(0.82, 0.68, 0.72, 0x926842, 15.4, QUAY_Y + 0.34, -9.7, -0.15);

  // Coiled ropes & draped fishing nets along the quay edge
  for (const rx of [-15.2, 6.4, 15.8]) {
    clutter.add(new THREE.TorusGeometry(0.32, 0.075, 5, 10), ROPE, rx, QUAY_Y + 0.08, -11.15, 0, Math.PI / 2, 0);
    clutter.add(new THREE.TorusGeometry(0.22, 0.065, 5, 10), ROPE, rx, QUAY_Y + 0.14, -11.15, 0, Math.PI / 2, 0);
  }
  clutter.box(2.4, 0.24, 0.95, NET, -18.5, QUAY_Y + 0.12, -10.7, 0.12);
  clutter.box(1.9, 0.18, 0.8, NET, 18.2, QUAY_Y + 0.09, -10.8, -0.18);

  // Wooden benches along the plaza sides (the west sea-facing bench lives in createSeasideProps as a seat)
  for (const [bx, bz, bry] of [
    [9.5, -3.2, 0],
    [9.8, 3.2, Math.PI],
  ] as const) {
    clutter.box(1.7, 0.1, 0.52, WOOD, bx, PLAZA_Y + 0.48, bz, bry);
    clutter.box(1.7, 0.38, 0.08, WOOD, bx, PLAZA_Y + 0.74, bz + (bry === 0 ? 0.22 : -0.22), bry);
    clutter.box(0.12, 0.46, 0.44, DARK_WOOD, bx - 0.68, PLAZA_Y + 0.23, bz, bry);
    clutter.box(0.12, 0.46, 0.44, DARK_WOOD, bx + 0.68, PLAZA_Y + 0.23, bz, bry);
  }

  // Terracotta flower pots flanking bakery & upper houses
  for (const [px, pz] of [
    [-11.1, 3.6],
    [-11.1, -0.6],
    [11.1, 3.5],
    [-3.6, 25.3],
    [3.6, 25.3],
  ] as const) {
    const py = layout.heightAt(px, pz);
    clutter.cyl(0.24, 0.17, 0.38, TERRACOTTA, px, py + 0.19, pz, 7);
    clutter.sphere(0.24, LEAF, px, py + 0.48, pz, 6);
    clutter.sphere(0.08, 0xd85b52, px + 0.08, py + 0.62, pz - 0.04, 5);
    clutter.sphere(0.08, 0xe8bc4e, px - 0.08, py + 0.58, pz + 0.06, 5);
  }

  // Wooden lantern posts flanking the plaza (supporting the interactive plaza lanterns)
  for (const lx of [-8.8, 8.8]) {
    clutter.cyl(0.1, 0.13, 4.9, DARK_WOOD, lx, PLAZA_Y + 2.45, -0.5, 7);
    clutter.box(0.36, 0.22, 0.36, STONE, lx, PLAZA_Y + 0.11, -0.5);
  }
  // Overhead lantern cable + washing-line cable (static strings)
  clutter.box(17.6, 0.03, 0.03, DARK_WOOD, 0, PLAZA_Y + 4.7, -0.5);
  const washGroundY = layout.heightAt(0, 18.0);
  clutter.box(9.2, 0.03, 0.03, ROPE, 0, washGroundY + 2.85, 18.0);

  return clutter.build('seaside-clutter', 0x47392d);
}

export function createSeasideProps(
  layout: SeasideLayout,
  includeClutter = true,
  seatHandle?: { sit?: (seat: SeatSpec) => void; isSitting?: () => boolean },
): RoomBuild {
  const group = new THREE.Group();
  group.name = 'seaside-props';
  const interactables: Interactable[] = [];
  const lights: THREE.Light[] = [];
  const colliders: Box[] = [];
  const updaters: Array<(dt: number, elapsed: number) => void> = [];

  const WOOD = SEASIDE_PALETTE.wood;
  const DARK_WOOD = SEASIDE_PALETTE.woodDark;
  const BRASS = SEASIDE_PALETTE.brass;
  const ROPE = 0xc9b086;
  const QUAY_Y = 1.4;
  const PLAZA_Y = 1.6;
  const washGroundY = layout.heightAt(0, 18.0);

  if (includeClutter) {
    group.add(buildSeasideClutter(layout));
  }

  // ============================================================================
  // 1. INTERACTABLE 1: BAKERY SHOP DOORBELL (SWING BELL + PHASE-OFFSET CLAPPER)
  // ============================================================================
  const bellGroup = new THREE.Group();
  bellGroup.name = 'seaside-shop-doorbell';
  // Mounted right beside the bakery doorway facing +X onto the plaza
  bellGroup.position.set(-11.35, PLAZA_Y + 1.95, 0.15);

  const bracket = new PieceCollector()
    .box(0.32, 0.06, 0.06, DARK_WOOD, -0.12, 0.18, 0)
    .box(0.06, 0.28, 0.12, DARK_WOOD, -0.24, 0.08, 0)
    .build('doorbell-bracket', 0x382518);
  bellGroup.add(bracket);

  const bellPivot = new THREE.Group();
  bellPivot.position.set(0.02, 0.16, 0);
  const bellBody = new PieceCollector()
    .cyl(0.05, 0.14, 0.22, BRASS, 0, -0.14, 0, 8)
    .add(new THREE.TorusGeometry(0.135, 0.02, 5, 10), BRASS, 0, -0.25, 0, 0, Math.PI / 2, 0)
    .build('doorbell-body', 0x6b4e1e);
  bellPivot.add(bellBody);

  const clapperPivot = new THREE.Group();
  clapperPivot.position.set(0.02, 0.14, 0);
  const clapper = new PieceCollector()
    .cyl(0.014, 0.014, 0.26, DARK_WOOD, 0, -0.15, 0, 6)
    .sphere(0.045, BRASS, 0, -0.29, 0, 8)
    .build('doorbell-clapper', 0x5c4218);
  clapperPivot.add(clapper);

  bellGroup.add(bellPivot, clapperPivot);
  group.add(bellGroup);

  const bellSwing = new Swing(2.1, 1.5);
  const clapperSwing = new Swing(2.55, 1.15);
  interactables.push({
    object: bellGroup,
    prompt: () => '摇响门铃',
    interact: () => {
      bellSwing.kick(5.2);
      clapperSwing.kick(-7.6);
    },
  });
  updaters.push((dt) => {
    bellSwing.update(dt);
    clapperSwing.update(dt);
    bellPivot.rotation.z = bellSwing.angle;
    clapperPivot.rotation.z = clapperSwing.angle;
  });

  // ============================================================================
  // 2. INTERACTABLE 2: WASHING LINE WITH 4 CLOTHES (GENTLE BREEZE + PHASED SWING)
  // ============================================================================
  const washGroup = new THREE.Group();
  washGroup.name = 'seaside-washing-line';
  washGroup.position.set(0, washGroundY + 2.85, 18.0);

  const garmentSpecs: Array<{ x: number; w: number; h: number; color: number; outline: number }> = [
    { x: -2.4, w: 0.68, h: 0.88, color: 0xd96b52, outline: 0x6b3224 },
    { x: -0.8, w: 0.56, h: 0.96, color: 0xf2e8d4, outline: 0x7a705e },
    { x: 0.8, w: 0.64, h: 1.02, color: 0x6aa8a0, outline: 0x335854 },
    { x: 2.4, w: 0.58, h: 0.84, color: 0xe6bc56, outline: 0x735b24 },
  ];
  const clothPivots: THREE.Group[] = [];
  const clothSwings: Swing[] = [];
  garmentSpecs.forEach((g, idx) => {
    const pivot = new THREE.Group();
    pivot.position.set(g.x, -0.02, 0);
    const cloth = new PieceCollector()
      .box(g.w, g.h, 0.05, g.color, 0, -g.h / 2, 0)
      .box(0.05, 0.1, 0.08, WOOD, -g.w * 0.34, 0.02, 0) // left peg
      .box(0.05, 0.1, 0.08, WOOD, g.w * 0.34, 0.02, 0) // right peg
      .build(`washing-garment-${idx}`, g.outline);
    pivot.add(cloth);
    washGroup.add(pivot);
    clothPivots.push(pivot);
    clothSwings.push(new Swing(1.0 + idx * 0.14, 0.85));
  });
  group.add(washGroup);

  interactables.push({
    object: washGroup,
    prompt: () => '拨一下晾着的衣服',
    interact: () => {
      const kicks = [4.4, -3.8, 4.9, -4.2];
      for (let i = 0; i < clothSwings.length; i++) {
        clothSwings[i].kick(kicks[i]);
      }
    },
  });
  updaters.push((dt, elapsed) => {
    const gust = 0.65 + 0.85 * windUniforms.uMacroGust.value;
    for (let i = 0; i < clothSwings.length; i++) {
      clothSwings[i].update(dt);
      const breeze = Math.sin(elapsed * 1.45 + i * 0.95) * 0.09 * gust;
      clothPivots[i].rotation.x = breeze + clothSwings[i].angle;
    }
  });

  // ============================================================================
  // 3. INTERACTABLE 3: PIER-TIP PEBBLE PILE (3-PEBBLE POOL + WATER RIPPLES)
  // ============================================================================
  const pebblePileGroup = new THREE.Group();
  pebblePileGroup.name = 'seaside-pebble-pile';
  pebblePileGroup.position.set(0, QUAY_Y, -32.2);

  const pileMesh = new PieceCollector()
    .sphere(0.14, 0x8e8b84, -0.14, 0.09, 0.06, 7)
    .sphere(0.12, 0x767570, 0.12, 0.08, 0.08, 7)
    .sphere(0.13, 0xa29d94, 0.02, 0.09, -0.12, 7)
    .sphere(0.1, 0x6d6c68, -0.03, 0.17, 0.01, 7)
    .sphere(0.09, 0x99958c, 0.14, 0.07, -0.08, 7)
    .build('seaside-pebble-pile-mesh', 0x474540);
  pebblePileGroup.add(pileMesh);
  group.add(pebblePileGroup);

  interface PebbleSlot {
    mesh: THREE.Mesh;
    ripple: THREE.Mesh;
    rippleMat: THREE.MeshBasicMaterial;
    flying: boolean;
    vel: THREE.Vector3;
    rippleAge: number;
  }
  const pebbleSlots: PebbleSlot[] = [];
  for (let i = 0; i < 3; i++) {
    const pMesh = ownedMesh(new THREE.SphereGeometry(0.075, 8, 6), 0x84827c, `seaside-thrown-pebble-${i}`, 0x3e3d3a, false);
    pMesh.visible = false;
    group.add(pMesh);

    const rGeo = new THREE.RingGeometry(0.18, 0.34, 20);
    rGeo.rotateX(-Math.PI / 2);
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xf4faf8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const rMesh = new THREE.Mesh(rGeo, rMat);
    rMesh.name = `seaside-pebble-ripple-${i}`;
    rMesh.visible = false;
    rMesh.castShadow = false;
    rMesh.receiveShadow = false;
    group.add(rMesh);

    pebbleSlots.push({
      mesh: pMesh,
      ripple: rMesh,
      rippleMat: rMat,
      flying: false,
      vel: new THREE.Vector3(),
      rippleAge: Infinity,
    });
  }

  let nextPebbleSlot = 0;
  interactables.push({
    object: pebblePileGroup,
    prompt: () => '往海里扔石子',
    interact: () => {
      const idx = nextPebbleSlot;
      nextPebbleSlot = (nextPebbleSlot + 1) % pebbleSlots.length;
      const slot = pebbleSlots[idx];
      slot.mesh.position.set((idx - 1) * 0.12, QUAY_Y + 0.9, -32.6);
      slot.vel.set((idx - 1) * 1.5, 3.8, -7.6);
      slot.flying = true;
      slot.mesh.visible = true;
      slot.rippleAge = Infinity;
      slot.ripple.visible = false;
    },
  });
  updaters.push((dt) => {
    for (const slot of pebbleSlots) {
      if (slot.flying) {
        slot.vel.y -= 9.8 * dt;
        slot.mesh.position.addScaledVector(slot.vel, dt);
        if (slot.mesh.position.y <= layout.seaLevel) {
          slot.flying = false;
          cue('plop');
          slot.mesh.visible = false;
          slot.ripple.position.set(slot.mesh.position.x, layout.seaLevel + 0.05, slot.mesh.position.z);
          slot.ripple.scale.setScalar(0.5);
          slot.rippleAge = 0;
          slot.rippleMat.opacity = 0.85;
          slot.ripple.visible = true;
        }
      }
      if (slot.rippleAge < RIPPLE_DURATION) {
        slot.rippleAge += dt;
        if (slot.rippleAge >= RIPPLE_DURATION) {
          slot.ripple.visible = false;
          slot.rippleMat.opacity = 0;
        } else {
          const u = slot.rippleAge / RIPPLE_DURATION;
          slot.ripple.scale.setScalar(0.5 + u * 2.9);
          slot.rippleMat.opacity = (1 - u) * 0.85;
        }
      }
    }
  });

  // ============================================================================
  // 4. INTERACTABLE 4: MOORED BOAT BY THE QUAY (ROLL SWING + SEA BOB)
  // ============================================================================
  const boatGroup = new THREE.Group();
  boatGroup.name = 'seaside-moored-boat';
  const BOAT_X = -10.0;
  const BOAT_Z = -13.35;

  // Reachable quay-side mooring coil on the quay bollard at (-10, QUAY_Y, -11.65),
  // strictly inside z > -12.0 so the invisible 3 m quay guard collider never occludes aiming at it.
  const mooringCoil = new PieceCollector()
    .cyl(0.22, 0.24, 0.34, ROPE, BOAT_X, QUAY_Y + 0.48, -11.65, 8)
    .add(new THREE.TorusGeometry(0.22, 0.055, 5, 10), ROPE, BOAT_X, QUAY_Y + 0.36, -11.65, 0, Math.PI / 2, 0)
    .add(new THREE.TorusGeometry(0.22, 0.055, 5, 10), ROPE, BOAT_X, QUAY_Y + 0.56, -11.65, 0, Math.PI / 2, 0)
    .build('seaside-boat-mooring-coil', 0x6b5c42);
  const mooringLine = new PieceCollector()
    .box(0.08, 0.08, 1.55, ROPE, BOAT_X, QUAY_Y - 0.15, -12.35, 0, -0.62, 0)
    .build('seaside-boat-mooring-line', 0x6b5c42);
  boatGroup.add(mooringCoil, mooringLine);

  const boatHullPivot = new THREE.Group();
  boatHullPivot.position.set(BOAT_X, layout.seaLevel + 0.12, BOAT_Z);
  // Boat lies parallel to the quay (bow/stern along X); fore-aft roll is rotation.x
  const boatHull = new PieceCollector()
    .box(3.4, 0.42, 1.4, 0xf0e7d5, 0, 0.14, 0) // hull bottom
    .box(3.6, 0.24, 0.14, 0x3b7699, 0, 0.42, -0.66) // south gunwale
    .box(3.6, 0.24, 0.14, 0x3b7699, 0, 0.42, 0.66) // north gunwale
    .box(0.18, 0.28, 1.4, 0x3b7699, -1.72, 0.42, 0) // stern
    .box(0.45, 0.36, 0.9, 0x3b7699, 1.82, 0.36, 0) // bow prow
    .box(0.32, 0.08, 1.24, WOOD, -0.7, 0.34, 0) // aft thwart
    .box(0.32, 0.08, 1.24, WOOD, 0.45, 0.34, 0) // forward thwart
    .cyl(0.04, 0.04, 1.8, DARK_WOOD, 0.2, 0.44, 0.25, 6, 0, Math.PI / 2) // stowed oar
    .build('seaside-boat-hull', 0x2c4b5e);
  boatHullPivot.add(boatHull);
  boatGroup.add(boatHullPivot);
  group.add(boatGroup);

  const boatSwing = new Swing(0.85, 0.9);
  interactables.push({
    object: boatGroup,
    prompt: () => '推一下小船',
    interact: () => {
      boatSwing.kick(1.8);
    },
  });
  updaters.push((dt, elapsed) => {
    boatSwing.update(dt);
    const bob = Math.sin(elapsed * 1.25) * SEASIDE.waveAmplitude * 0.85;
    const idleRoll = Math.sin(elapsed * 1.05 + 0.7) * 0.05;
    boatHullPivot.position.y = layout.seaLevel + 0.12 + bob;
    boatHullPivot.rotation.x = idleRoll + boatSwing.angle;
  });

  // ============================================================================
  // 5. INTERACTABLE 5: SEAGULLS (1 INSTANCED MESH: 8 STARTLABLE + 3 HIGH CIRCLING)
  // ============================================================================
  const gullPerches: Array<[number, number, number]> = [
    [-5.5, QUAY_Y + 0.62, -11.65],  // quay bollard west
    [5.5, QUAY_Y + 0.62, -11.65],   // quay bollard east
    [-2.6, QUAY_Y + 0.58, -16.0],   // pier bollard west
    [2.6, QUAY_Y + 0.58, -22.0],    // pier bollard east
    [10.0, QUAY_Y + 0.62, -11.65],  // quay bollard far east
    [-16.0, QUAY_Y + 0.62, -11.65], // quay bollard far west
    [-14.8, PLAZA_Y + 6.85, 2.0],   // bakery roof ridge
    [14.8, PLAZA_Y + 7.05, 2.2],    // east plaza roof ridge
  ].slice(0, SEASIDE.gulls) as Array<[number, number, number]>;

  const BG_GULLS = 3;
  const TOTAL_GULLS = gullPerches.length + BG_GULLS;
  const gullTime = { value: 0 };
  const gullGeo = createGullGeometry();
  const flapArray = new Float32Array(TOTAL_GULLS * 2);
  for (let i = 0; i < TOTAL_GULLS; i++) {
    flapArray[i * 2] = i < gullPerches.length ? 0 : 0.26;
    flapArray[i * 2 + 1] = i * 1.7;
  }
  const flapAttr = new THREE.InstancedBufferAttribute(flapArray, 2);
  gullGeo.setAttribute('aFlap', flapAttr);

  const gullMat = createGullMaterial(gullTime);
  const gullMesh = new THREE.InstancedMesh(gullGeo, gullMat, TOTAL_GULLS);
  gullMesh.name = 'seaside-gulls';
  gullMesh.castShadow = false;
  gullMesh.receiveShadow = false;
  gullMesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  const gullOrbits = gullPerches.map((p, i) => ({
    perch: new THREE.Vector3(...p),
    perchYaw: (i % 2 === 0 ? 0.35 : -0.35) + (i * 0.25),
    radius: 10.5 + (i % 4) * 3.2,
    altitude: 9.5 + (i % 3) * 1.6,
    angle0: (i / gullPerches.length) * Math.PI * 2,
    speed: 0.65 + (i % 3) * 0.1,
    landStart: GULL_RETURN_START + i * GULL_STAGGER,
  }));

  const bgOrbits = [
    { cx: -12, cz: -36, r: 22, y: 19, speed: 0.32, phase: 0.4 },
    { cx: 14, cz: -44, r: 28, y: 23, speed: -0.26, phase: 2.3 },
    { cx: 4, cz: -28, r: 19, y: 17, speed: 0.38, phase: 4.5 },
  ];

  const writePerchedGulls = () => {
    for (let i = 0; i < gullOrbits.length; i++) {
      const g = gullOrbits[i];
      dummy.position.copy(g.perch);
      dummy.rotation.set(0, g.perchYaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      gullMesh.setMatrixAt(i, dummy.matrix);
      flapArray[i * 2] = 0;
    }
    flapAttr.needsUpdate = true;
    gullMesh.instanceMatrix.needsUpdate = true;
  };
  writePerchedGulls();
  // Initialise background gulls
  for (let b = 0; b < BG_GULLS; b++) {
    const o = bgOrbits[b];
    dummy.position.set(o.cx + Math.cos(o.phase) * o.r, o.y, o.cz + Math.sin(o.phase) * o.r);
    dummy.rotation.set(0, -o.phase, 0);
    dummy.scale.setScalar(1.1);
    dummy.updateMatrix();
    gullMesh.setMatrixAt(gullOrbits.length + b, dummy.matrix);
  }
  gullMesh.instanceMatrix.needsUpdate = true;
  gullMesh.computeBoundingSphere();
  group.add(gullMesh);

  let gullsFlying = false;
  let gullFlightTime = 0;
  const gullTotalFlight = GULL_RETURN_START + (gullOrbits.length - 1) * GULL_STAGGER + GULL_LAND_DURATION;

  interactables.push({
    object: gullMesh,
    prompt: () => (gullsFlying ? null : '喂海鸥'),
    interact: () => {
      if (gullsFlying) return;
      gullsFlying = true;
      gullFlightTime = 0;
    },
  });

  const orbitPos = new THREE.Vector3();
  const smooth01 = (t: number) => {
    const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
    return c * c * (3 - 2 * c);
  };

  updaters.push((dt, elapsed) => {
    gullTime.value = elapsed;

    // Always animate the 3 high-circling background gulls
    for (let b = 0; b < BG_GULLS; b++) {
      const o = bgOrbits[b];
      const ang = o.phase + elapsed * o.speed;
      const x = o.cx + Math.cos(ang) * o.r;
      const z = o.cz + Math.sin(ang) * o.r;
      const vx = -Math.sin(ang) * o.speed;
      const vz = Math.cos(ang) * o.speed;
      dummy.position.set(x, o.y + Math.sin(elapsed * 0.9 + b) * 0.6, z);
      dummy.rotation.set(0, Math.atan2(-vx, -vz), o.speed > 0 ? 0.22 : -0.22);
      dummy.scale.setScalar(1.1);
      dummy.updateMatrix();
      gullMesh.setMatrixAt(gullOrbits.length + b, dummy.matrix);
    }

    if (gullsFlying) {
      gullFlightTime += dt;
      if (gullFlightTime >= gullTotalFlight) {
        gullsFlying = false;
        gullFlightTime = 0;
        writePerchedGulls();
      } else {
        for (let i = 0; i < gullOrbits.length; i++) {
          const g = gullOrbits[i];
          const ang = g.angle0 + gullFlightTime * g.speed;
          orbitPos.set(
            Math.cos(ang) * g.radius,
            g.altitude + Math.sin(gullFlightTime * 1.8 + i) * 0.65,
            -22 + Math.sin(ang) * g.radius * 0.75,
          );
          const orbitYaw = Math.atan2(Math.sin(ang), -Math.cos(ang) * 0.75);

          if (gullFlightTime < GULL_ASCEND_DURATION) {
            const u = smooth01(gullFlightTime / GULL_ASCEND_DURATION);
            dummy.position.lerpVectors(g.perch, orbitPos, u);
            dummy.position.y += Math.sin(u * Math.PI) * 1.6;
            dummy.rotation.set(0, orbitYaw, 0.18 * u);
            flapArray[i * 2] = 0.34;
          } else if (gullFlightTime < g.landStart) {
            dummy.position.copy(orbitPos);
            dummy.rotation.set(0, orbitYaw, 0.24);
            flapArray[i * 2] = 0.28;
          } else {
            const u = smooth01((gullFlightTime - g.landStart) / GULL_LAND_DURATION);
            dummy.position.lerpVectors(orbitPos, g.perch, u);
            dummy.position.y += Math.sin(u * Math.PI) * 0.9;
            dummy.rotation.set(0, orbitYaw * (1 - u) + g.perchYaw * u, 0.2 * (1 - u));
            flapArray[i * 2] = u < 0.95 ? 0.26 * (1 - u * 0.7) : 0;
          }
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          gullMesh.setMatrixAt(i, dummy.matrix);
        }
        flapAttr.needsUpdate = true;
      }
    }

    gullMesh.instanceMatrix.needsUpdate = true;
  });

  // ============================================================================
  // 6. INTERACTABLE 6: PLAZA LANTERNS (COLOUR TOGGLE ONLY, ZERO LIGHTS ADDED)
  // ============================================================================
  const lanternGroup = new THREE.Group();
  lanternGroup.name = 'seaside-plaza-lanterns';

  const globeParts: THREE.BufferGeometry[] = [];
  const addGlobe = (x: number, y: number, z: number, r = 0.22) => {
    const raw = new THREE.SphereGeometry(r, 10, 8);
    raw.scale(0.85, 1.15, 0.85);
    raw.translate(x, y, z);
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();
    g.deleteAttribute('uv');
    globeParts.push(g);
  };
  // 7 festive globes draped across the plaza
  for (let i = 0; i < 7; i++) {
    const u = i / 6;
    const x = -7.2 + u * 14.4;
    const sag = Math.sin(u * Math.PI) * 0.65;
    addGlobe(x, PLAZA_Y + 4.45 - sag, -0.5);
  }

  const lanternGeo = mergeGeometries(globeParts, false);
  for (const p of globeParts) p.dispose();
  if (!lanternGeo) throw new Error('Failed to merge lantern globes');
  const lanternMat = new THREE.MeshBasicMaterial({ color: LANTERN_OFF });
  const lanternMesh = new THREE.Mesh(lanternGeo, lanternMat);
  lanternMesh.name = 'seaside-lantern-globes';
  lanternMesh.castShadow = false;
  lanternMesh.receiveShadow = false;
  lanternGroup.add(lanternMesh);

  // Reachable low switch-lantern hanging beside the east lantern post (eye height 3.2 m)
  const switchGeo = new THREE.SphereGeometry(0.2, 10, 8);
  switchGeo.scale(0.85, 1.15, 0.85);
  const switchLantern = new THREE.Mesh(switchGeo, lanternMat);
  switchLantern.name = 'seaside-lantern-switch';
  switchLantern.position.set(8.5, PLAZA_Y + 1.35, -0.5);
  switchLantern.castShadow = false;
  switchLantern.receiveShadow = false;
  lanternGroup.add(switchLantern);

  // Small dark caps on each lantern (own material)
  const capCollector = new PieceCollector();
  for (let i = 0; i < 7; i++) {
    const u = i / 6;
    const x = -7.2 + u * 14.4;
    const sag = Math.sin(u * Math.PI) * 0.65;
    capCollector.cyl(0.11, 0.14, 0.08, DARK_WOOD, x, PLAZA_Y + 4.72 - sag, -0.5, 8);
  }
  capCollector.cyl(0.1, 0.12, 0.08, DARK_WOOD, 8.5, PLAZA_Y + 1.6, -0.5, 8);
  capCollector.box(0.32, 0.05, 0.05, DARK_WOOD, 8.64, PLAZA_Y + 1.64, -0.5);
  lanternGroup.add(capCollector.build('seaside-lantern-caps', 0x382518, false));
  group.add(lanternGroup);

  let lanternsLit = false;
  interactables.push({
    object: lanternGroup,
    prompt: () => (lanternsLit ? '熄灭灯笼' : '点亮灯笼'),
    interact: () => {
      lanternsLit = !lanternsLit;
      lanternMat.color.setHex(lanternsLit ? LANTERN_ON : LANTERN_OFF);
    },
  });

  // ============================================================================
  // 7. INTERACTABLE 7: 2ND-FLOOR SHUTTERS ON SEAFOAM HOUSE (TWO LEAVES OPEN OUTWARD)
  // ============================================================================
  const shutterHouse = layout.houses.find((h) => h.role === 'shutters');
  const shGroup = new THREE.Group();
  shGroup.name = 'seaside-window-shutters';

  const shCenter = shutterHouse?.center ?? [-7.8, layout.heightAt(-7.8, 11.0), 11.0];
  const shRotY = shutterHouse?.rotY ?? -0.04;
  const shHalfW = (shutterHouse?.size[0] ?? 6.2) / 2;
  // Local (+shHalfW + 0.09, 2.75, 1.1) rotated by shRotY around house center
  const cosS = Math.cos(shRotY);
  const sinS = Math.sin(shRotY);
  const lxS = shHalfW + 0.1;
  const lzS = 1.1;
  shGroup.position.set(
    shCenter[0] + lxS * cosS + lzS * sinS,
    shCenter[1] + 2.75,
    shCenter[2] - lxS * sinS + lzS * cosS,
  );
  shGroup.rotation.y = shRotY;

  const SHUTTER_COLOR = 0x4b7b8c;
  const SHUTTER_OUTLINE = 0x284550;

  // North shutter leaf hinged at z = -0.52 (opens outward toward +X / -Z)
  const northShutterPivot = new THREE.Group();
  northShutterPivot.position.set(0, 0, -0.5);
  const northShutter = new PieceCollector()
    .box(0.06, 1.12, 0.48, SHUTTER_COLOR, 0, 0, 0.24)
    .box(0.075, 0.08, 0.42, 0x3b6574, 0, 0.3, 0.24)
    .box(0.075, 0.08, 0.42, 0x3b6574, 0, 0, 0.24)
    .box(0.075, 0.08, 0.42, 0x3b6574, 0, -0.3, 0.24)
    .build('seaside-shutter-north', SHUTTER_OUTLINE);
  northShutterPivot.add(northShutter);

  // South shutter leaf hinged at z = +0.52 (opens outward toward +X / +Z)
  const southShutterPivot = new THREE.Group();
  southShutterPivot.position.set(0, 0, 0.5);
  const southShutter = new PieceCollector()
    .box(0.06, 1.12, 0.48, SHUTTER_COLOR, 0, 0, -0.24)
    .box(0.075, 0.08, 0.42, 0x3b6574, 0, 0.3, -0.24)
    .box(0.075, 0.08, 0.42, 0x3b6574, 0, 0, -0.24)
    .box(0.075, 0.08, 0.42, 0x3b6574, 0, -0.3, -0.24)
    .build('seaside-shutter-south', SHUTTER_OUTLINE);
  southShutterPivot.add(southShutter);

  shGroup.add(northShutterPivot, southShutterPivot);
  group.add(shGroup);

  const shutterToggle = new Toggle(0.45, false);
  const SHUTTER_OPEN_RAD = THREE.MathUtils.degToRad(125);
  interactables.push({
    object: shGroup,
    prompt: () => (shutterToggle.open ? '关上百叶窗' : '推开百叶窗'),
    interact: () => shutterToggle.toggle(),
  });
  updaters.push((dt) => {
    shutterToggle.update(dt);
    const a = shutterToggle.t * SHUTTER_OPEN_RAD;
    northShutterPivot.rotation.y = a;
    southShutterPivot.rotation.y = -a;
  });

  // ============================================================================
  // 8. INTERACTABLE 8: HARBOUR OVERLOOK BENCH (W4)
  // ============================================================================
  const harbourBench = buildWoodenBench({
    name: 'seaside-harbour-bench',
    x: -9.5,
    y: PLAZA_Y,
    z: -3.2,
    yaw: 0, // faces -Z straight out across the quay, pier and sea
    length: 1.7,
    depth: 0.52,
    seatHeight: 0.48,
    backrest: true,
    woodColor: WOOD,
    legColor: DARK_WOOD,
    outlineColor: 0x3a2b1d,
  });
  group.add(harbourBench.mesh);
  colliders.push(harbourBench.collider);
  interactables.push(
    createSeat({
      id: 'seaside-harbour',
      object: harbourBench.mesh,
      seatPos: new THREE.Vector3(-9.5, PLAZA_Y + 0.48, -3.2),
      yaw: 0,
      pitch: 0.02,
      standPos: new THREE.Vector3(-9.5, PLAZA_Y, -4.3),
      onSit: seatHandle?.sit,
      isSitting: seatHandle?.isSitting,
    }),
  );

  return {
    group,
    interactables,
    lights,
    colliders,
    update(dt: number, elapsed: number) {
      for (let i = 0; i < updaters.length; i++) updaters[i](dt, elapsed);
    },
    dispose() {
      disposeObject3D(group);
      for (const l of lights) l.dispose();
    },
  };
}
