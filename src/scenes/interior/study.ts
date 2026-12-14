import * as THREE from 'three';
import type { Interactable } from '../../interact/Interactable';
import { Spinner, Toggle } from '../../interact/behaviours';
import { disposeObject3D } from '../../render/dispose';
import type { RoomBuild } from '../RoomBuild';
import type { Box, Layout } from './layout';
import { PieceCollector, ownedMesh } from '../../render/meshUtil';

const LAMP_INTENSITY = 7.0;

export function createStudy(layout: Layout): RoomBuild {
  const group = new THREE.Group();
  group.name = 'room-study';
  const y0 = layout.rooms.study.floorY; // 4.8
  const interactables: Interactable[] = [];
  const lights: THREE.Light[] = [];
  const colliders: Box[] = [];
  const updaters: Array<(dt: number, elapsed: number) => void> = [];

  const WOOD = 0x764f33;
  const DARK_WOOD = 0x4d311e;
  const BRASS = 0xc99c47;
  const PARCHMENT = 0xe8d9b5;
  const BOOK_COLORS = [0x8b3a3a, 0x3b5c78, 0x4e6e48, 0x9a7538, 0x6b4772, 0x7e4d3a];

  // ============================================================================
  // 1. STATIC STUDY FURNITURE & CLUTTER (1 merged mesh + 1 outline)
  // ============================================================================
  const stat = new PieceCollector();

  // Writing desk along west wall (x = -6.9..-5.75, z = 0.8..3.2, top at y0 + 0.78)
  stat.box(1.15, 0.08, 2.4, WOOD, -6.32, y0 + 0.76, 2.0); // tabletop
  stat.box(1.05, 0.72, 0.55, DARK_WOOD, -6.35, y0 + 0.36, 1.1); // north pedestal
  stat.box(1.05, 0.72, 0.55, DARK_WOOD, -6.35, y0 + 0.36, 2.9); // south pedestal
  stat.box(0.14, 0.72, 1.25, DARK_WOOD, -6.82, y0 + 0.36, 2.0); // back modesty panel
  // Desk clutter: ink bottle, quill, rolled scrolls, book stack
  stat.cyl(0.045, 0.055, 0.1, 0x263445, -6.05, y0 + 0.85, 2.1, 8); // ink bottle
  stat.cyl(0.01, 0.015, 0.24, 0xf2ece1, -6.03, y0 + 0.96, 2.12, 6, 0.3, -0.2); // quill
  stat.cyl(0.045, 0.045, 0.42, PARCHMENT, -6.45, y0 + 0.84, 1.85, 8, Math.PI / 2, 0.2); // scroll
  stat.cyl(0.042, 0.042, 0.38, PARCHMENT, -6.5, y0 + 0.84, 2.25, 8, Math.PI / 2, -0.35);
  stat.box(0.24, 0.06, 0.18, BOOK_COLORS[0], -6.55, y0 + 0.83, 2.55, 0.12);
  stat.box(0.22, 0.055, 0.16, BOOK_COLORS[2], -6.54, y0 + 0.885, 2.54, -0.1);
  // Desk collider recessed slightly behind drawer front (x = -5.78)
  colliders.push({ center: [-6.35, y0 + 0.4, 2.0], size: [1.1, 0.8, 2.4] });

  // Tall bookcase along east partition wall (x = -0.7..-0.14, z = 2.2..4.4)
  stat.box(0.54, 2.3, 0.08, DARK_WOOD, -0.42, y0 + 1.15, 2.24); // north side
  stat.box(0.54, 2.3, 0.08, DARK_WOOD, -0.42, y0 + 1.15, 4.36); // south side
  stat.box(0.08, 2.3, 2.2, DARK_WOOD, -0.18, y0 + 1.15, 3.3); // back panel
  for (let s = 0; s < 5; s++) {
    const sy = y0 + 0.12 + s * 0.54;
    stat.box(0.52, 0.06, 2.12, WOOD, -0.42, sy, 3.3);
    if (s < 4) {
      // Populate shelves with colourful books, leaving a clear gap on shelf 2 (s=2) around z = 3.3 for the interactable book
      for (let b = 0; b < 11; b++) {
        const bz = 2.42 + b * 0.175;
        if (s === 2 && Math.abs(bz - 3.3) < 0.16) continue;
        const bh = 0.28 + ((b * 7 + s * 3) % 4) * 0.04;
        stat.box(0.28, bh, 0.11, BOOK_COLORS[(b + s * 2) % BOOK_COLORS.length], -0.45, sy + 0.03 + bh / 2, bz);
      }
    }
  }
  // Bookcase collider recessed behind front spine of interactable book
  colliders.push({ center: [-0.42, y0 + 1.15, 3.3], size: [0.54, 2.3, 2.2] });

  // Small round side table in south-east corner for the brass armillary sphere (x = -1.6, z = 4.1)
  stat.cyl(0.42, 0.42, 0.07, WOOD, -1.6, y0 + 0.74, 4.1, 14);
  stat.cyl(0.08, 0.12, 0.7, DARK_WOOD, -1.6, y0 + 0.36, 4.1, 10);
  stat.cyl(0.32, 0.35, 0.06, DARK_WOOD, -1.6, y0 + 0.03, 4.1, 12);
  colliders.push({ center: [-1.6, y0 + 0.39, 4.1], size: [0.8, 0.78, 0.8] });

  // Floor book stacks & scroll basket near north-west corner (clear of doorway & path)
  stat.box(0.32, 0.08, 0.24, BOOK_COLORS[1], -5.9, y0 + 0.04, 0.15, 0.2);
  stat.box(0.28, 0.07, 0.22, BOOK_COLORS[3], -5.88, y0 + 0.115, 0.16, -0.1);
  stat.box(0.26, 0.06, 0.2, BOOK_COLORS[4], -5.91, y0 + 0.18, 0.14, 0.35);
  stat.cyl(0.22, 0.18, 0.42, 0xa87d4a, -1.0, y0 + 0.21, 1.55, 10); // scroll tub
  stat.cyl(0.04, 0.04, 0.56, PARCHMENT, -1.03, y0 + 0.38, 1.52, 8, 0.15, 0.1);
  stat.cyl(0.04, 0.04, 0.52, PARCHMENT, -0.95, y0 + 0.36, 1.6, 8, -0.1, -0.15);

  // Study woven rug
  stat.box(3.4, 0.02, 2.8, 0x455c6e, -3.5, y0 + 0.01, 2.1);
  stat.box(3.0, 0.024, 2.4, 0xc7a258, -3.5, y0 + 0.012, 2.1);
  stat.box(2.7, 0.028, 2.1, 0x455c6e, -3.5, y0 + 0.014, 2.1);

  group.add(stat.build('study-static', 0x3f2e20));

  // ============================================================================
  // 2. INTERACTABLE 1: GLOBE ON DESK (SPINNER)
  // ============================================================================
  const globeRoot = new THREE.Group();
  globeRoot.name = 'study-globe';
  globeRoot.position.set(-6.15, y0 + 0.8, 1.2);

  const globeStand = new PieceCollector()
    .cyl(0.14, 0.16, 0.04, DARK_WOOD, 0, 0.02, 0, 12)
    .cyl(0.025, 0.035, 0.14, BRASS, 0, 0.1, 0, 8)
    .torus(0.24, 0.016, BRASS, 0, 0.34, 0, 0, Math.PI / 4)
    .build('study-globe-stand', 0x4a341c);
  globeRoot.add(globeStand);

  const globeTilt = new THREE.Group();
  globeTilt.position.set(0, 0.34, 0);
  globeTilt.rotation.z = 0.41; // 23.5 deg axial tilt
  const globeSphere = new PieceCollector()
    .sphere(0.2, 0x5c94a8, 0, 0, 0, 14) // ocean
    .box(0.22, 0.14, 0.22, 0x7ba15c, 0.09, 0.06, 0.06, 0.3) // continent blobs
    .box(0.18, 0.16, 0.16, 0x8ea862, -0.09, -0.04, -0.08, -0.4)
    .box(0.16, 0.12, 0.18, 0xc9b27a, 0.04, -0.09, 0.09, 0.6)
    .build('study-globe-sphere', 0x2f4d57);
  globeTilt.add(globeSphere);
  globeRoot.add(globeTilt);
  group.add(globeRoot);

  const globeSpinner = new Spinner(1.1);
  interactables.push({
    object: globeRoot,
    prompt: () => '转动地球仪',
    interact: () => globeSpinner.kick(7.5),
  });
  updaters.push((dt) => {
    globeSpinner.update(dt);
    globeSphere.rotation.y = globeSpinner.angle;
  });

  // ============================================================================
  // 3. INTERACTABLE 2: BOOK ON BOOKSHELF (PULL OUT 0.25 m + SLIGHT TILT)
  // ============================================================================
  const shelfBookGroup = new THREE.Group();
  shelfBookGroup.name = 'study-shelf-book';
  const sbX0 = -0.52;
  shelfBookGroup.position.set(sbX0, y0 + 1.4, 3.3);

  const shelfBookMesh = new PieceCollector()
    .box(0.32, 0.34, 0.1, 0xa83832, 0, 0, 0)
    .box(0.3, 0.31, 0.07, PARCHMENT, 0.015, 0, 0)
    .box(0.03, 0.28, 0.105, BRASS, -0.15, 0, 0) // gold spine trim
    .build('study-shelf-book-mesh', 0x521c18);
  shelfBookGroup.add(shelfBookMesh);
  group.add(shelfBookGroup);

  const shelfBookToggle = new Toggle(0.35, false);
  interactables.push({
    object: shelfBookGroup,
    prompt: () => (shelfBookToggle.open ? '放回书' : '抽出书'),
    interact: () => shelfBookToggle.toggle(),
  });
  updaters.push((dt) => {
    shelfBookToggle.update(dt);
    const t = shelfBookToggle.t;
    shelfBookGroup.position.x = sbX0 - t * 0.25;
    shelfBookGroup.rotation.z = t * 0.22;
  });

  // ============================================================================
  // 4. INTERACTABLE 3: WALL STAR CHART (SCROLL UNROLLS ALONG Y)
  // ============================================================================
  const chartRoot = new THREE.Group();
  chartRoot.name = 'study-star-chart';
  chartRoot.position.set(-0.22, y0 + 2.05, 0.55);

  const topRoller = new PieceCollector()
    .cyl(0.038, 0.038, 1.1, DARK_WOOD, 0, 0, 0, 10, Math.PI / 2)
    .sphere(0.048, BRASS, 0, 0, -0.56, 8)
    .sphere(0.048, BRASS, 0, 0, 0.56, 8)
    .build('star-chart-top-roller', 0x3b2416);
  chartRoot.add(topRoller);

  const chartPivot = new THREE.Group();
  const chartCollector = new PieceCollector()
    .box(0.02, 1.0, 0.96, 0x263554, 0, -0.5, 0); // deep night-sky parchment
  // Constellation dots & golden circle on the chart
  chartCollector.torus(0.32, 0.012, BRASS, -0.015, -0.5, 0, 0, Math.PI / 2);
  const stars: Array<[number, number]> = [
    [-0.25, -0.22], [-0.35, 0.14], [-0.52, -0.05], [-0.62, 0.24],
    [-0.75, -0.18], [-0.45, 0.3], [-0.68, 0.02], [-0.3, -0.32],
  ];
  for (const [sy, sz] of stars) {
    chartCollector.sphere(0.022, 0xf6e29c, -0.018, sy, sz, 6);
  }
  const chartCanvas = chartCollector.build('star-chart-canvas', 0x1a2438);
  chartPivot.add(chartCanvas);
  chartRoot.add(chartPivot);

  const bottomRoller = ownedMesh(
    new THREE.CylinderGeometry(0.032, 0.032, 1.06, 10).rotateX(Math.PI / 2),
    DARK_WOOD,
    'star-chart-bottom-roller',
    0x3b2416,
  );
  chartRoot.add(bottomRoller);
  group.add(chartRoot);

  const chartToggle = new Toggle(0.5, false);
  const updateChart = () => {
    const sc = 0.12 + chartToggle.t * 0.88;
    chartPivot.scale.set(1, sc, 1);
    bottomRoller.position.y = -sc;
  };
  updateChart();

  interactables.push({
    object: chartRoot,
    prompt: () => (chartToggle.open ? '卷起星图' : '展开星图'),
    interact: () => chartToggle.toggle(),
  });
  updaters.push((dt) => {
    chartToggle.update(dt);
    updateChart();
  });

  // ============================================================================
  // 5. INTERACTABLE 4: DESK DRAWER (SLIDES OUT 0.35 m, NO COLLIDER)
  // ============================================================================
  const drawerX0 = -5.85;
  const drawerGroup = new THREE.Group();
  drawerGroup.name = 'study-desk-drawer';
  drawerGroup.position.set(drawerX0, y0 + 0.63, 2.0);

  const drawerMesh = new PieceCollector()
    .box(0.45, 0.14, 0.96, WOOD, -0.12, 0, 0) // drawer box
    .box(0.05, 0.16, 1.04, DARK_WOOD, 0.11, 0, 0) // drawer face
    .sphere(0.035, BRASS, 0.16, 0, 0, 8) // brass pull knob
    .build('study-drawer-mesh', 0x3b2416);
  drawerGroup.add(drawerMesh);
  group.add(drawerGroup);

  const drawerToggle = new Toggle(0.35, false);
  interactables.push({
    object: drawerGroup,
    prompt: () => (drawerToggle.open ? '关上抽屉' : '打开抽屉'),
    interact: () => drawerToggle.toggle(),
  });
  updaters.push((dt) => {
    drawerToggle.update(dt);
    drawerGroup.position.x = drawerX0 + drawerToggle.t * 0.35;
  });

  // ============================================================================
  // 6. INTERACTABLE 5: DESK LAMP (INTENSITY-ONLY TOGGLE, STARTS ON)
  // ============================================================================
  const lampGroup = new THREE.Group();
  lampGroup.name = 'study-desk-lamp';
  lampGroup.position.set(-6.15, y0 + 0.8, 2.85);

  const lampBody = new PieceCollector()
    .cyl(0.11, 0.14, 0.05, BRASS, 0, 0.025, 0, 12) // base
    .cyl(0.024, 0.03, 0.36, BRASS, 0, 0.22, 0, 8) // stem
    .cyl(0.1, 0.22, 0.22, 0x4f7d5a, 0, 0.44, 0, 14) // green banker shade
    .build('study-lamp-body', 0x2c4733);
  lampGroup.add(lampBody);

  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });
  const bulbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), bulbMat);
  bulbMesh.name = 'study-lamp-bulb';
  bulbMesh.position.set(0, 0.36, 0);
  lampGroup.add(bulbMesh);
  group.add(lampGroup);

  const lampLight = new THREE.PointLight(0xffcf87, LAMP_INTENSITY, 11, 1.5);
  lampLight.name = 'study-lamp-light';
  lampLight.position.set(-5.95, y0 + 1.25, 2.85);
  lampLight.castShadow = false;
  lights.push(lampLight);

  const lampToggle = new Toggle(0.12, true); // Starts ON
  const bulbLit = new THREE.Color(0xffe49e);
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
  // 7. INTERACTABLE 6: BRASS ARMILLARY SPHERE (MULTI-RING SPINNERS)
  // ============================================================================
  const armGroup = new THREE.Group();
  armGroup.name = 'study-armillary';
  armGroup.position.set(-1.6, y0 + 0.78, 4.1);

  const armBase = new PieceCollector()
    .cyl(0.15, 0.18, 0.06, DARK_WOOD, 0, 0.03, 0, 12)
    .cyl(0.03, 0.04, 0.16, BRASS, 0, 0.13, 0, 8)
    .sphere(0.055, BRASS, 0, 0.44, 0, 10)
    .build('armillary-base', 0x4d3518);
  armGroup.add(armBase);

  const ringRadii = [0.27, 0.22, 0.17];
  const ringSpinners = [new Spinner(0.9), new Spinner(0.7), new Spinner(0.55)];
  const ringMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < ringRadii.length; i++) {
    const rm = ownedMesh(
      new THREE.TorusGeometry(ringRadii[i], 0.015, 8, 24),
      i === 1 ? 0xd8b25a : BRASS,
      `armillary-ring-${i}`,
      0x5a3e1a,
    );
    rm.position.set(0, 0.44, 0);
    rm.rotation.set(i * 0.55, i * 0.8, 0);
    armGroup.add(rm);
    ringMeshes.push(rm);
  }
  group.add(armGroup);

  interactables.push({
    object: armGroup,
    prompt: () => '拨动天球仪',
    interact: () => {
      ringSpinners[0].kick(5.5);
      ringSpinners[1].kick(-7.8);
      ringSpinners[2].kick(10.5);
    },
  });
  updaters.push((dt) => {
    for (let i = 0; i < ringSpinners.length; i++) {
      ringSpinners[i].update(dt);
      ringMeshes[i].rotation.y = ringSpinners[i].angle + i * 0.8;
      ringMeshes[i].rotation.x = ringSpinners[i].angle * (0.4 + i * 0.25) + i * 0.55;
    }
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
