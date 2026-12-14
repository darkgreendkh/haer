import * as THREE from 'three';
import type { Interactable } from '../../interact/Interactable';
import { Pulse, Swing, Toggle } from '../../interact/behaviours';
import { disposeObject3D } from '../../render/dispose';
import type { RoomBuild } from '../RoomBuild';
import type { Box, Layout } from './layout';
import { PieceCollector, ownedMesh } from '../../render/meshUtil';

const LAMP_INTENSITY = 6.5;

export function createBedroom(layout: Layout): RoomBuild {
  const group = new THREE.Group();
  group.name = 'room-bedroom';
  const y0 = layout.rooms.bedroom.floorY; // 4.8
  const interactables: Interactable[] = [];
  const lights: THREE.Light[] = [];
  const colliders: Box[] = [];
  const updaters: Array<(dt: number, elapsed: number) => void> = [];

  const WOOD = 0x825a3c;
  const DARK_WOOD = 0x573a24;
  const BRASS = 0xc99c47;
  const QUILT = 0x7b4e5a;
  const SHEET = 0xf0e6d2;
  const CURTAIN = 0x6f8594;
  const RUG_MAIN = 0xc29864;
  const RUG_TRIM = 0x8a5b44;

  // ============================================================================
  // 1. STATIC BEDROOM FURNITURE & CLUTTER (1 merged mesh + 1 outline)
  // ============================================================================
  const stat = new PieceCollector();

  // Cosy wooden bed along west-south corner (x = 0.25..2.3, z = 2.45..4.45)
  stat.box(2.05, 0.3, 1.9, DARK_WOOD, 1.28, y0 + 0.22, 3.45); // bed base
  stat.box(0.14, 1.25, 2.0, DARK_WOOD, 0.3, y0 + 0.625, 3.45); // headboard against west wall
  stat.box(0.12, 0.62, 2.0, DARK_WOOD, 2.26, y0 + 0.31, 3.45); // footboard
  stat.box(1.9, 0.2, 1.8, SHEET, 1.28, y0 + 0.44, 3.45); // mattress & sheet
  stat.box(1.38, 0.23, 1.84, QUILT, 1.54, y0 + 0.455, 3.45); // folded quilt
  colliders.push({ center: [1.28, y0 + 0.34, 3.45], size: [2.05, 0.68, 2.0] });

  // Nightstand north of bed (x = 0.28..1.02, z = 1.4..2.1)
  stat.box(0.72, 0.6, 0.68, WOOD, 0.65, y0 + 0.3, 1.75);
  stat.box(0.78, 0.06, 0.74, DARK_WOOD, 0.65, y0 + 0.62, 1.75);
  // Collider recessed behind drawer face at x = 1.04
  colliders.push({ center: [0.64, y0 + 0.32, 1.75], size: [0.7, 0.64, 0.72] });

  // Wardrobe carcass along east wall north of window (x = 6.22..6.95, z = -0.65..0.42)
  stat.box(0.72, 2.15, 0.08, DARK_WOOD, 6.58, y0 + 1.075, -0.62); // north side
  stat.box(0.72, 2.15, 0.08, DARK_WOOD, 6.58, y0 + 1.075, 0.38); // south side
  stat.box(0.08, 2.15, 1.08, DARK_WOOD, 6.91, y0 + 1.075, -0.12); // back
  stat.box(0.76, 0.1, 1.12, DARK_WOOD, 6.58, y0 + 2.15, -0.12); // cornice top
  stat.box(0.7, 0.1, 1.04, DARK_WOOD, 6.58, y0 + 0.05, -0.12); // plinth
  // Hanging coats & folded sweaters visible inside when wardrobe door opens
  stat.cyl(0.02, 0.02, 0.96, BRASS, 6.58, y0 + 1.85, -0.12, 8, Math.PI / 2);
  stat.box(0.18, 0.85, 0.24, 0x4c6278, 6.58, y0 + 1.38, -0.35);
  stat.box(0.18, 0.78, 0.22, 0x8e5648, 6.58, y0 + 1.42, -0.05);
  stat.box(0.18, 0.82, 0.22, 0x677b54, 6.58, y0 + 1.4, 0.2);
  // Wardrobe collider recessed behind front door leaf at x = 6.18
  colliders.push({ center: [6.6, y0 + 1.1, -0.12], size: [0.68, 2.2, 1.08] });

  // Coat rack in south-east corner (x = 6.2, z = 4.25)
  stat.cyl(0.04, 0.055, 1.78, DARK_WOOD, 6.2, y0 + 0.89, 4.25, 8);
  stat.cyl(0.26, 0.28, 0.06, DARK_WOOD, 6.2, y0 + 0.03, 4.25, 10);
  stat.cyl(0.18, 0.16, 0.14, 0x6f5542, 6.2, y0 + 1.84, 4.25, 10); // hat crown
  stat.cyl(0.3, 0.3, 0.03, 0x6f5542, 6.2, y0 + 1.77, 4.25, 12); // hat brim
  stat.box(0.14, 0.55, 0.1, 0x9b4d44, 6.08, y0 + 1.35, 4.25, 0, 0, 0.15); // hanging scarf

  // Decorative wall hanging & framed landscape on west partition wall
  stat.box(0.04, 0.78, 0.56, DARK_WOOD, 0.16, y0 + 1.85, 0.45);
  stat.box(0.05, 0.64, 0.44, 0x8fb09a, 0.17, y0 + 1.85, 0.45);
  stat.cyl(0.025, 0.025, 0.88, DARK_WOOD, 0.17, y0 + 2.32, 3.45, 8, Math.PI / 2);
  stat.box(0.03, 0.68, 0.72, 0xc78f56, 0.16, y0 + 1.94, 3.45); // tapestry above headboard

  // Curtain rod above the south grassland window (x = 1.9..5.3, z = 4.84)
  stat.cyl(0.028, 0.028, 3.6, DARK_WOOD, 3.6, y0 + 2.94, 4.84, 8, 0, Math.PI / 2);
  stat.sphere(0.045, BRASS, 1.78, y0 + 2.94, 4.84, 8);
  stat.sphere(0.045, BRASS, 5.42, y0 + 2.94, 4.84, 8);

  // Bedroom soft woven rug
  stat.box(3.2, 0.02, 2.5, RUG_TRIM, 3.6, y0 + 0.01, 2.2);
  stat.box(2.8, 0.026, 2.1, RUG_MAIN, 3.6, y0 + 0.013, 2.2);

  group.add(stat.build('bedroom-static', 0x453124));

  // ============================================================================
  // 2. INTERACTABLE 1: CURTAINS (TWO PANELS DRAWING APART ON SOUTH WINDOW)
  // ============================================================================
  const curtainRoot = new THREE.Group();
  curtainRoot.name = 'bedroom-curtains';
  curtainRoot.position.set(3.6, y0 + 2.9, 4.82);

  // Left panel pivots at x = -1.62, right panel pivots at x = +1.62 (south window x = 2.0..5.2)
  const leftCurtainPivot = new THREE.Group();
  leftCurtainPivot.position.set(-1.62, 0, 0);
  const leftCurtain = new PieceCollector()
    .box(1.22, 2.1, 0.07, CURTAIN, 0.61, -1.05, 0)
    .box(1.22, 0.08, 0.08, 0xd9c292, 0.61, -2.06, 0)
    .build('bedroom-curtain-left', 0x3b4954);
  leftCurtainPivot.add(leftCurtain);

  const rightCurtainPivot = new THREE.Group();
  rightCurtainPivot.position.set(1.62, 0, 0);
  const rightCurtain = new PieceCollector()
    .box(1.22, 2.1, 0.07, CURTAIN, -0.61, -1.05, 0)
    .box(1.22, 0.08, 0.08, 0xd9c292, -0.61, -2.06, 0)
    .build('bedroom-curtain-right', 0x3b4954);
  rightCurtainPivot.add(rightCurtain);

  const valance = new PieceCollector()
    .box(3.32, 0.16, 0.1, CURTAIN, 0, -0.06, 0.02)
    .box(3.32, 0.04, 0.11, 0xd9c292, 0, -0.14, 0.02)
    .build('bedroom-curtain-valance', 0x3b4954);

  curtainRoot.add(leftCurtainPivot, rightCurtainPivot, valance);
  group.add(curtainRoot);

  const curtainToggle = new Toggle(0.55, false);
  const updateCurtains = () => {
    // Closed: each panel spans ~1.18 m from jamb (leaving a pleasant sunlit gap in the middle);
    // Open: gathered neatly to ~0.35 m at each side for full grassland panorama.
    const sx = 0.96 - curtainToggle.t * 0.66;
    leftCurtainPivot.scale.set(sx, 1, 1);
    rightCurtainPivot.scale.set(sx, 1, 1);
  };
  updateCurtains();

  interactables.push({
    object: curtainRoot,
    prompt: () => (curtainToggle.open ? '拉上窗帘' : '拉开窗帘'),
    interact: () => curtainToggle.toggle(),
  });
  updaters.push((dt) => {
    curtainToggle.update(dt);
    updateCurtains();
  });

  // ============================================================================
  // 3. INTERACTABLE 2: BEDSIDE LAMP (INTENSITY-ONLY TOGGLE, STARTS ON)
  // ============================================================================
  const lampGroup = new THREE.Group();
  lampGroup.name = 'bedroom-bedside-lamp';
  lampGroup.position.set(0.68, y0 + 0.65, 1.75);

  const lampBody = new PieceCollector()
    .cyl(0.1, 0.13, 0.06, 0x9b6b4c, 0, 0.03, 0, 12)
    .cyl(0.05, 0.08, 0.24, 0xc7a078, 0, 0.17, 0, 10)
    .cyl(0.11, 0.19, 0.22, 0xead5aa, 0, 0.37, 0, 14) // warm linen shade
    .build('bedroom-lamp-body', 0x5c4632);
  lampGroup.add(lampBody);

  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4a4 });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), bulbMat);
  bulb.name = 'bedroom-lamp-bulb';
  bulb.position.set(0, 0.3, 0);
  lampGroup.add(bulb);
  group.add(lampGroup);

  const lampLight = new THREE.PointLight(0xffd296, LAMP_INTENSITY, 10, 1.5);
  lampLight.name = 'bedroom-lamp-light';
  lampLight.position.set(0.95, y0 + 1.12, 1.75);
  lampLight.castShadow = false;
  lights.push(lampLight);

  const lampToggle = new Toggle(0.12, true); // Starts ON
  const bulbLit = new THREE.Color(0xffe4a4);
  const bulbDim = new THREE.Color(0x6e6253);

  interactables.push({
    object: lampGroup,
    prompt: () => (lampToggle.open ? '关灯' : '开灯'),
    interact: () => lampToggle.toggle(),
  });
  updaters.push((dt) => {
    lampToggle.update(dt);
    const t = lampToggle.t;
    lampLight.intensity = LAMP_INTENSITY * t;
    bulbMat.color.copy(bulbDim).lerp(bulbLit, t);
  });

  // ============================================================================
  // 4. INTERACTABLE 3: WINDOW WIND CHIME (STAGGERED SWINGS)
  // ============================================================================
  const chimeRoot = new THREE.Group();
  chimeRoot.name = 'bedroom-wind-chime';
  chimeRoot.position.set(6.62, y0 + 2.55, 2.0);

  const chimeRing = new PieceCollector()
    .cyl(0.012, 0.012, 0.25, BRASS, 0, 0.12, 0, 6)
    .torus(0.14, 0.015, WOOD, 0, 0, 0, Math.PI / 2)
    .build('wind-chime-ring', 0x4d341c);
  chimeRoot.add(chimeRing);

  const chimeCount = 5;
  const chimeSwings: Swing[] = [];
  const chimePivots: THREE.Group[] = [];
  const chimeColors = [0xd4a852, 0x8fb5c4, 0xd4a852, 0xc78976, 0xd4a852];

  for (let i = 0; i < chimeCount; i++) {
    const a = (i / chimeCount) * Math.PI * 2;
    const len = 0.34 + (i % 3) * 0.08;
    const piv = new THREE.Group();
    piv.position.set(Math.cos(a) * 0.11, 0, Math.sin(a) * 0.11);
    const tube = new PieceCollector()
      .cyl(0.016, 0.016, len, chimeColors[i], 0, -len / 2 - 0.12, 0, 8)
      .cyl(0.005, 0.005, 0.12, 0xd8cdb8, 0, -0.06, 0, 6)
      .build(`wind-chime-tube-${i}`, 0x4d3c22);
    piv.add(tube);
    chimeRoot.add(piv);
    chimePivots.push(piv);
    chimeSwings.push(new Swing(1.25 + i * 0.16, 0.85));
  }
  group.add(chimeRoot);

  interactables.push({
    object: chimeRoot,
    prompt: () => '碰一下风铃',
    interact: () => {
      for (let i = 0; i < chimeSwings.length; i++) {
        chimeSwings[i].kick((i % 2 === 0 ? 1 : -1) * (3.2 + i * 0.6));
      }
    },
  });
  updaters.push((dt, elapsed) => {
    for (let i = 0; i < chimeSwings.length; i++) {
      chimeSwings[i].update(dt);
      const breeze = 0.03 * Math.sin(elapsed * 1.4 + i * 1.1);
      chimePivots[i].rotation.x = chimeSwings[i].angle + breeze;
      chimePivots[i].rotation.z = chimeSwings[i].angle * 0.45;
    }
  });

  // ============================================================================
  // 5. INTERACTABLE 4: WARDROBE DOOR (SWINGS OPEN 100 DEG, NO COLLIDER)
  // ============================================================================
  const wardDoorHinge = new THREE.Group();
  wardDoorHinge.name = 'bedroom-wardrobe-door';
  wardDoorHinge.position.set(6.2, y0 + 0.1, 0.34);

  const wardDoorMesh = new PieceCollector()
    .box(0.06, 2.0, 0.94, WOOD, 0, 1.0, -0.47)
    .box(0.075, 1.76, 0.72, 0x916645, -0.01, 1.0, -0.47) // recessed panel detail
    .sphere(0.04, BRASS, -0.06, 1.0, -0.82, 8) // brass knob
    .build('bedroom-wardrobe-door-mesh', 0x422b1a);
  wardDoorHinge.add(wardDoorMesh);
  group.add(wardDoorHinge);

  const wardToggle = new Toggle(0.5, false);
  interactables.push({
    object: wardDoorHinge,
    prompt: () => (wardToggle.open ? '关上衣柜' : '打开衣柜'),
    interact: () => wardToggle.toggle(),
  });
  updaters.push((dt) => {
    wardToggle.update(dt);
    wardDoorHinge.rotation.y = wardToggle.t * THREE.MathUtils.degToRad(100);
  });

  // ============================================================================
  // 6. INTERACTABLE 5: NIGHTSTAND DRAWER (SLIDES OUT 0.3 m, NO COLLIDER)
  // ============================================================================
  const nsX0 = 0.72;
  const nsDrawer = new THREE.Group();
  nsDrawer.name = 'bedroom-nightstand-drawer';
  nsDrawer.position.set(nsX0, y0 + 0.43, 1.75);

  const nsDrawerMesh = new PieceCollector()
    .box(0.54, 0.16, 0.56, WOOD, 0.04, 0, 0)
    .box(0.05, 0.18, 0.62, DARK_WOOD, 0.32, 0, 0)
    .sphere(0.032, BRASS, 0.37, 0, 0, 8)
    .build('bedroom-nightstand-drawer-mesh', 0x422b1a);
  nsDrawer.add(nsDrawerMesh);
  group.add(nsDrawer);

  const nsToggle = new Toggle(0.32, false);
  interactables.push({
    object: nsDrawer,
    prompt: () => (nsToggle.open ? '关上抽屉' : '打开抽屉'),
    interact: () => nsToggle.toggle(),
  });
  updaters.push((dt) => {
    nsToggle.update(dt);
    nsDrawer.position.x = nsX0 + nsToggle.t * 0.3;
  });

  // ============================================================================
  // 7. INTERACTABLE 6: PILLOW (PULSE SQUASH & BOUNCE BACK)
  // ============================================================================
  const pillowGroup = new THREE.Group();
  pillowGroup.name = 'bedroom-pillow';
  pillowGroup.position.set(0.75, y0 + 0.54, 3.45);

  const pillowMesh = ownedMesh(
    new THREE.BoxGeometry(0.46, 0.18, 0.76),
    0xf5ecda,
    'bedroom-pillow-mesh',
    0x7d705c,
  );
  pillowMesh.position.set(0, 0.09, 0);
  pillowGroup.add(pillowMesh);
  group.add(pillowGroup);

  const pillowPulse = new Pulse(0.42);
  interactables.push({
    object: pillowGroup,
    prompt: () => '拍拍枕头',
    interact: () => pillowPulse.trigger(),
  });
  updaters.push((dt) => {
    pillowPulse.update(dt);
    const p = pillowPulse.t;
    pillowGroup.scale.set(1 + p * 0.14, 1 - p * 0.42, 1 + p * 0.14);
  });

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
