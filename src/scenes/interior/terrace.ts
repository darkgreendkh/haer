import * as THREE from 'three';
import type { FrameContext } from '../../core/GameScene';
import { windUniforms } from '../../core/WindField';
import type { Interactable } from '../../interact/Interactable';
import { Spinner, Swing } from '../../interact/behaviours';
import { buildWoodenBench, createSeat, type SeatSpec } from '../../player/Seat';
import { disposeObject3D } from '../../render/dispose';
import type { RoomBuild } from '../RoomBuild';
import type { Box, Layout } from './layout';
import { PieceCollector } from '../../render/meshUtil';

export interface TerraceSeatHandle {
  sit?: (seat: SeatSpec) => void;
  isSitting?: () => boolean;
}

export function createTerrace(layout: Layout, seatHandle?: TerraceSeatHandle): RoomBuild {
  const group = new THREE.Group();
  group.name = 'room-terrace';
  const y0 = layout.rooms.terrace.floorY; // 9.0
  const interactables: Interactable[] = [];
  const lights: THREE.Light[] = [];
  const colliders: Box[] = [];
  const updaters: Array<(dt: number, elapsed: number) => void> = [];

  const WOOD = 0x875f3e;
  const DARK_WOOD = 0x573b24;
  const BRASS = 0xc99c47;
  const IRON = 0x4c4c52;
  const TERRACOTTA = 0xb56343;
  const LEAF_DARK = 0x4c7842;
  const LEAF_LIGHT = 0x6b9b54;
  const FLAG_RED = 0xb8463c;

  // ============================================================================
  // 1. STATIC TERRACE PROPS: WOODEN CRATES, GARDEN BENCH, BELL BRACKET
  // ============================================================================
  const stat = new PieceCollector();

  // Wooden crates stacked in north-west corner of terrace (x = -1.35, z = -2.1)
  stat.box(0.75, 0.58, 0.75, WOOD, -1.35, y0 + 0.29, -2.15, 0.08);
  stat.box(0.55, 0.44, 0.55, DARK_WOOD, -1.25, y0 + 0.8, -2.1, -0.18);
  stat.box(0.62, 0.48, 0.58, WOOD, -0.55, y0 + 0.24, -2.3, -0.12);
  colliders.push({ center: [-1.1, y0 + 0.5, -2.15], size: [1.3, 1.0, 0.9] });

  // Garden bench along east railing (x = 5.3, z = -0.5, facing -X) — interactive seat (W4)
  const terraceBench = buildWoodenBench({
    name: 'terrace-bench',
    x: 5.3,
    y: y0,
    z: -0.5,
    yaw: Math.PI / 2,
    length: 1.75,
    depth: 0.52,
    seatHeight: 0.46,
    backrest: true,
    woodColor: WOOD,
    legColor: DARK_WOOD,
    outlineColor: 0x3f2d20,
  });
  group.add(terraceBench.mesh);
  colliders.push(terraceBench.collider);
  interactables.push(
    createSeat({
      id: 'castle-terrace',
      object: terraceBench.mesh,
      seatPos: new THREE.Vector3(5.3, y0 + 0.46, -0.5),
      yaw: Math.PI / 2, // faces -X across the terrace and sky
      pitch: 0.04,
      standPos: new THREE.Vector3(4.3, y0, -0.5),
      onSit: seatHandle?.sit,
      isSitting: seatHandle?.isSitting,
    }),
  );

  // Fixed tripod legs for brass telescope at (-0.85, y0, 1.75)
  stat.cyl(0.035, 0.045, 1.18, DARK_WOOD, -0.85 - 0.24, y0 + 0.56, 1.75 - 0.14, 6, -0.2, 0.25);
  stat.cyl(0.035, 0.045, 1.18, DARK_WOOD, -0.85 + 0.24, y0 + 0.56, 1.75 - 0.14, 6, -0.2, -0.25);
  stat.cyl(0.035, 0.045, 1.18, DARK_WOOD, -0.85, y0 + 0.56, 1.75 + 0.26, 6, 0.28, 0);
  stat.cyl(0.09, 0.09, 0.1, BRASS, -0.85, y0 + 1.14, 1.75, 10);
  colliders.push({ center: [-0.85, y0 + 0.55, 1.75], size: [0.6, 1.1, 0.6] });

  // Fixed post for weathervane at (2.0, y0, 2.45)
  stat.cyl(0.045, 0.055, 1.38, IRON, 2.0, y0 + 0.69, 2.45, 8);
  stat.box(0.48, 0.035, 0.035, IRON, 2.0, y0 + 1.24, 2.45); // N-S crossbar
  stat.box(0.035, 0.035, 0.48, IRON, 2.0, y0 + 1.24, 2.45); // E-W crossbar

  // Fixed bracket for hanging brass bell on stairhead archway post at (2.55, y0 + 1.88, -2.72)
  stat.box(0.08, 0.08, 0.45, DARK_WOOD, 2.55, y0 + 1.92, -2.78);
  stat.box(0.08, 0.36, 0.08, DARK_WOOD, 2.55, y0 + 1.78, -2.96);

  // Fixed flagpole base beside east railing at (5.45, y0, 1.8)
  stat.cyl(0.14, 0.16, 0.14, IRON, 5.45, y0 + 0.07, 1.8, 10);

  group.add(stat.build('terrace-static', 0x3f2d20));

  // ============================================================================
  // 2. INTERACTABLE 1: BRASS TELESCOPE (SPINNER ABOUT VERTICAL Y)
  // ============================================================================
  const scopePivot = new THREE.Group();
  scopePivot.name = 'terrace-telescope';
  scopePivot.position.set(-0.85, y0 + 1.22, 1.75);

  const scopeMesh = new PieceCollector()
    .cyl(0.085, 0.055, 0.96, BRASS, 0, 0.06, 0.08, 12, Math.PI / 2 - 0.18) // main tube tilted slightly up
    .cyl(0.098, 0.098, 0.08, 0xd8b25a, 0, 0.15, 0.56, 12, Math.PI / 2 - 0.18) // objective collar
    .cyl(0.04, 0.04, 0.18, IRON, 0, -0.03, -0.45, 10, Math.PI / 2 - 0.18) // eyepiece
    .build('terrace-telescope-mesh', 0x5c421c);
  scopePivot.add(scopeMesh);
  group.add(scopePivot);

  const scopeSpinner = new Spinner(1.3);
  interactables.push({
    object: scopePivot,
    prompt: () => '转动望远镜',
    interact: () => scopeSpinner.kick(5.0),
  });
  updaters.push((dt) => {
    scopeSpinner.update(dt);
    scopePivot.rotation.y = scopeSpinner.angle;
  });

  // ============================================================================
  // 3. INTERACTABLE 2: WEATHERVANE (SPINNER ABOUT VERTICAL Y)
  // ============================================================================
  const vanePivot = new THREE.Group();
  vanePivot.name = 'terrace-weathervane';
  vanePivot.position.set(2.0, y0 + 1.44, 2.45);

  const vaneMesh = new PieceCollector()
    .cyl(0.02, 0.02, 0.2, BRASS, 0, 0.04, 0, 8)
    .box(0.03, 0.04, 0.78, BRASS, 0, 0.08, 0) // arrow shaft
    .cone(0.07, 0.18, BRASS, 0, 0.08, 0.44, 6) // arrow tip (rotated via sub-box below)
    .box(0.025, 0.18, 0.22, 0xc77e38, 0, 0.12, -0.34) // tail fin
    .box(0.03, 0.2, 0.2, BRASS, 0, 0.22, 0.04) // crest silhouette
    .build('terrace-weathervane-mesh', 0x523b18);
  vanePivot.add(vaneMesh);
  group.add(vanePivot);

  const vaneSpinner = new Spinner(0.95);
  interactables.push({
    object: vanePivot,
    prompt: () => '拨动风向标',
    interact: () => vaneSpinner.kick(8.5),
  });
  updaters.push((dt) => {
    vaneSpinner.update(dt);
    vanePivot.rotation.y = vaneSpinner.angle;
  });

  // ============================================================================
  // 4. INTERACTABLE 3: POTTED PLANT (SWING)
  // ============================================================================
  const plantRoot = new THREE.Group();
  plantRoot.name = 'terrace-potted-plant';
  plantRoot.position.set(-1.35, y0, -0.55);

  const potMesh = new PieceCollector()
    .cyl(0.28, 0.2, 0.42, TERRACOTTA, 0, 0.21, 0, 12)
    .cyl(0.31, 0.31, 0.06, TERRACOTTA, 0, 0.42, 0, 12)
    .cyl(0.25, 0.25, 0.04, 0x4b3828, 0, 0.42, 0, 10) // soil
    .build('terrace-pot-mesh', 0x5c3020);
  plantRoot.add(potMesh);

  const foliagePivot = new THREE.Group();
  foliagePivot.position.set(0, 0.42, 0);
  const foliageMesh = new PieceCollector()
    .cyl(0.03, 0.045, 0.45, DARK_WOOD, 0, 0.22, 0, 8)
    .sphere(0.24, LEAF_DARK, 0, 0.56, 0, 10)
    .sphere(0.18, LEAF_LIGHT, 0.14, 0.44, 0.08, 8)
    .sphere(0.17, LEAF_LIGHT, -0.14, 0.48, -0.06, 8)
    .sphere(0.15, LEAF_DARK, 0.02, 0.72, -0.08, 8)
    .build('terrace-foliage-mesh', 0x264222);
  foliagePivot.add(foliageMesh);
  plantRoot.add(foliagePivot);
  group.add(plantRoot);

  const plantSwing = new Swing(1.5, 1.4);
  interactables.push({
    object: plantRoot,
    prompt: () => '碰一下盆栽',
    interact: () => plantSwing.kick(3.4),
  });
  updaters.push((dt, elapsed) => {
    plantSwing.update(dt);
    const gust = 0.6 + 0.8 * windUniforms.uMacroGust.value;
    const wind = 0.025 * gust * Math.sin(elapsed * 1.9);
    foliagePivot.rotation.z = plantSwing.angle + wind;
    foliagePivot.rotation.x = plantSwing.angle * 0.35;
  });

  // ============================================================================
  // 5. INTERACTABLE 4: SMALL FLAG (SWING)
  // ============================================================================
  const flagPivot = new THREE.Group();
  flagPivot.name = 'terrace-small-flag';
  flagPivot.position.set(5.45, y0 + 0.14, 1.8);

  const flagMesh = new PieceCollector()
    .cyl(0.025, 0.03, 1.68, DARK_WOOD, 0, 0.84, 0, 8) // mast
    .sphere(0.05, BRASS, 0, 1.72, 0, 8) // finial
    .box(0.62, 0.36, 0.03, FLAG_RED, -0.32, 1.48, 0) // pennant flag
    .box(0.18, 0.18, 0.038, 0xf2dca0, -0.26, 1.48, 0) // emblem square
    .build('terrace-flag-mesh', 0x5c241e);
  flagPivot.add(flagMesh);
  group.add(flagPivot);

  const flagSwing = new Swing(1.6, 1.2);
  interactables.push({
    object: flagPivot,
    prompt: () => '摇一摇小旗',
    interact: () => flagSwing.kick(3.6),
  });
  updaters.push((dt, elapsed) => {
    flagSwing.update(dt);
    const gust = 0.6 + 0.9 * windUniforms.uMacroGust.value;
    const breeze = 0.055 * gust * Math.sin(elapsed * 2.4);
    flagPivot.rotation.z = flagSwing.angle * 0.35;
    flagPivot.rotation.y = flagSwing.angle * 0.9 + breeze;
  });

  // ============================================================================
  // 6. INTERACTABLE 5: HANGING BRASS BELL (SWING)
  // ============================================================================
  const bellPivot = new THREE.Group();
  bellPivot.name = 'terrace-brass-bell';
  bellPivot.position.set(2.55, y0 + 1.88, -2.62);

  const bellMesh = new PieceCollector()
    .cyl(0.014, 0.014, 0.24, IRON, 0, -0.12, 0, 6) // chain
    .cyl(0.08, 0.17, 0.24, BRASS, 0, -0.34, 0, 14) // bell body
    .torus(0.165, 0.02, BRASS, 0, -0.45, 0, Math.PI / 2) // lip
    .sphere(0.045, IRON, 0, -0.47, 0, 8) // clapper
    .build('terrace-bell-mesh', 0x5c421a);
  bellPivot.add(bellMesh);
  group.add(bellPivot);

  const bellSwing = new Swing(1.4, 0.9);
  interactables.push({
    object: bellPivot,
    prompt: () => '敲一下铜铃',
    interact: () => bellSwing.kick(5.2),
  });
  updaters.push((dt) => {
    bellSwing.update(dt);
    bellPivot.rotation.z = bellSwing.angle;
  });

  return {
    group,
    interactables,
    lights,
    colliders,
    update(dt: number, elapsed: number, _frame?: FrameContext) {
      for (let i = 0; i < updaters.length; i++) updaters[i](dt, elapsed);
    },
    dispose() {
      disposeObject3D(group);
      for (const l of lights) l.dispose();
    },
  };
}
