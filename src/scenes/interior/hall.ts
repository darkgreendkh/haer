import * as THREE from 'three';
import { currentBreath } from '../../core/BreathRhythm';
import type { Interactable } from '../../interact/Interactable';
import { Swing, Toggle } from '../../interact/behaviours';
import { buildWoodenBench, createSeat, type SeatSpec } from '../../player/Seat';
import { disposeObject3D } from '../../render/dispose';
import { PieceCollector, ownedMesh } from '../../render/meshUtil';
import type { RoomBuild } from '../RoomBuild';
import type { Box, Layout } from './layout';
import { WORLD_DIAL, magicDoorState } from './magicDoorState';

export const FIRE = {
  maxLevel: 3,
  decaySeconds: 40,
  intensityPerLevel: [0, 6, 10, 15],
};

const FLAME_VERT = /* glsl */ `
uniform float uTime;
uniform float uScale;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  float sway = sin(uTime * 6.5 + p.y * 5.0 + p.x * 4.0) * 0.06 * uv.y;
  float gust = cos(uTime * 4.2 + p.z * 5.0) * 0.04 * uv.y;
  p.x += sway;
  p.z += gust;
  p.y *= uScale;
  p.xz *= 0.8 + 0.25 * uScale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FLAME_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
void main() {
  // Pure abstract flickering magical flame — no eyes, no face, no anthropomorphic features.
  vec2 uv = vUv;
  float dx = abs(uv.x - 0.5) * 2.0;
  float taper = 1.0 - pow(uv.y, 0.75);
  float wobble = 0.08 * sin(uv.y * 9.0 - uTime * 9.0);
  float shape = smoothstep(taper + wobble, taper * 0.35, dx) * smoothstep(0.0, 0.14, uv.y) * (1.0 - smoothstep(0.75, 1.0, uv.y));
  vec3 core = vec3(1.0, 0.95, 0.65);
  vec3 mid = vec3(1.0, 0.52, 0.12);
  vec3 tip = vec3(0.85, 0.22, 0.05);
  vec3 col = mix(core, mid, smoothstep(0.1, 0.55, uv.y));
  col = mix(col, tip, smoothstep(0.55, 0.95, uv.y));
  float alpha = shape * 0.88;
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(col * 1.35, alpha);
}
`;

/** Builds crossed vertical flame planes merged into one geometry (purely abstract magical fire). */
function createFlameMesh(): { mesh: THREE.Mesh; uniforms: { uTime: { value: number }; uScale: { value: number } } } {
  const planes = [0, Math.PI / 3, (2 * Math.PI) / 3];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  planes.forEach((rot, idx) => {
    const w = idx === 0 ? 0.58 : 0.48;
    const h = idx === 0 ? 0.72 : 0.62;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const base = idx * 4;
    const verts: Array<[number, number, number, number, number]> = [
      [-w / 2, 0, 0, 0, 0],
      [w / 2, 0, 0, 1, 0],
      [w / 2, h, 0, 1, 1],
      [-w / 2, h, 0, 0, 1],
    ];
    for (const [vx, vy, vz, u, v] of verts) {
      positions.push(vx * c - vz * s, vy, vx * s + vz * c);
      uvs.push(u, v);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);

  const uniforms = { uTime: { value: 0 }, uScale: { value: 0.75 } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'fireplace-flame';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return { mesh, uniforms };
}

export interface HallDoorHandle {
  isOpen(): boolean;
  worldReady(): boolean;
  sit?: (seat: SeatSpec) => void;
  isSitting?: () => boolean;
}

const DEFAULT_DOOR_HANDLE: HallDoorHandle = {
  isOpen: () => false,
  worldReady: () => true,
};

export function createHall(_layout: Layout, door: HallDoorHandle = DEFAULT_DOOR_HANDLE): RoomBuild {
  const group = new THREE.Group();
  group.name = 'room-hall';
  const interactables: Interactable[] = [];
  const lights: THREE.Light[] = [];
  const colliders: Box[] = [];
  const updaters: Array<(dt: number, elapsed: number) => void> = [];

  // ============================================================================
  // 1. STATIC HALL FURNITURE & COSY CLUTTER (merged into 1 mesh + 1 outline)
  // ============================================================================
  const stat = new PieceCollector();
  const STONE = 0x7e756a;
  const DARK_STONE = 0x5c554d;
  const WOOD = 0x7b5234;
  const DARK_WOOD = 0x523520;
  const BRASS = 0xc99c47;
  const COPPER = 0xb86e3c;
  const RUG_MAIN = 0x9b4638;
  const RUG_TRIM = 0xd6a95e;
  const WICKER = 0xb68b52;
  const HERB_GREEN = 0x5d7a47;
  const BOOK_COLORS = [0x8b3a3a, 0x3b5c78, 0x4e6e48, 0x9a7538, 0x6b4772];

  // Fireplace stone hearth & chimney breast on west wall (x = -7..-5.9, z = 0.0..2.0)
  // Left pillar, right pillar, back firebrick wall, hearth slab, wooden mantelpiece, chimney hood
  stat.box(1.1, 0.22, 2.2, DARK_STONE, -6.45, 0.11, 1.0); // hearth base
  stat.box(0.35, 1.4, 2.0, DARK_STONE, -6.82, 0.9, 1.0); // back firebrick
  stat.box(0.95, 1.4, 0.42, STONE, -6.5, 0.9, 0.12); // north jamb
  stat.box(0.95, 1.4, 0.42, STONE, -6.5, 0.9, 1.88); // south jamb
  stat.box(1.05, 0.45, 2.18, STONE, -6.48, 1.82, 1.0); // lintel
  stat.box(1.15, 0.14, 2.4, DARK_WOOD, -6.42, 2.12, 1.0); // mantelpiece
  stat.box(0.85, 2.32, 1.75, STONE, -6.58, 3.34, 1.0); // chimney breast to ceiling
  // Candlesticks & stacked trinkets on mantelpiece
  stat.cyl(0.06, 0.08, 0.24, BRASS, -6.15, 2.31, 0.25, 8);
  stat.cyl(0.03, 0.03, 0.18, 0xf2e8cf, -6.15, 2.52, 0.25, 8);
  stat.cyl(0.06, 0.08, 0.24, BRASS, -6.15, 2.31, 1.75, 8);
  stat.cyl(0.03, 0.03, 0.18, 0xf2e8cf, -6.15, 2.52, 1.75, 8);
  stat.box(0.24, 0.08, 0.32, BOOK_COLORS[0], -6.2, 2.23, 0.95, 0.15);
  stat.box(0.22, 0.07, 0.28, BOOK_COLORS[1], -6.2, 2.3, 0.98, -0.1);
  // Firewood stack north of fireplace
  for (let i = 0; i < 4; i++) {
    stat.cyl(0.09, 0.09, 0.55, DARK_WOOD, -6.55 + (i % 2) * 0.18, 0.12 + Math.floor(i / 2) * 0.16, -0.45, 8, Math.PI / 2);
  }
  // Fireplace static colliders (jambs + back + upper hood, leaving front firebox opening clear for raycast)
  colliders.push({ center: [-6.5, 2.2, 0.12], size: [1.0, 4.4, 0.45] });
  colliders.push({ center: [-6.5, 2.2, 1.88], size: [1.0, 4.4, 0.45] });
  colliders.push({ center: [-6.82, 2.2, 1.0], size: [0.36, 4.4, 1.4] });

  // Hanging copper pot rack & kitchen counter along west wall south of fireplace (z = 2.7..4.5)
  stat.box(0.65, 0.85, 1.8, WOOD, -6.65, 0.425, 3.6); // kitchen bench
  stat.box(0.72, 0.08, 1.88, DARK_WOOD, -6.62, 0.88, 3.6); // bench top
  stat.box(0.18, 0.08, 1.8, DARK_WOOD, -6.65, 2.02, 3.6); // overhead pot rail
  stat.box(0.45, 0.08, 0.08, DARK_WOOD, -6.78, 2.02, 2.8); // rail bracket
  stat.box(0.45, 0.08, 0.08, DARK_WOOD, -6.78, 2.02, 4.4); // rail bracket
  // Bowls & jars on kitchen bench
  stat.cyl(0.15, 0.09, 0.12, 0xd8c3a2, -6.55, 0.98, 3.0, 10);
  stat.cyl(0.11, 0.11, 0.22, 0x6f8c7a, -6.62, 1.03, 3.45, 10);
  stat.cyl(0.09, 0.12, 0.26, 0xb87a4b, -6.52, 1.05, 4.0, 10);
  // Hanging dried herb bundles above the bench
  for (let h = 0; h < 3; h++) {
    stat.cone(0.11, 0.34, HERB_GREEN, -6.82, 2.38, 2.95 + h * 0.55, 7);
    stat.cyl(0.02, 0.02, 0.16, WICKER, -6.82, 2.6, 2.95 + h * 0.55, 6);
  }
  // Wicker baskets in southwest corner
  stat.cyl(0.28, 0.22, 0.38, WICKER, -5.65, 0.19, 4.35, 10);
  stat.sphere(0.09, 0xb84336, -5.68, 0.41, 4.32, 8);
  stat.sphere(0.08, 0xc99c3c, -5.56, 0.4, 4.4, 8);
  stat.cyl(0.24, 0.19, 0.32, WICKER, -5.05, 0.16, 4.42, 10);
  colliders.push({ center: [-6.65, 0.46, 3.6], size: [0.75, 0.92, 1.88] });

  // Magic Door brass outer trim & dial backing plaque on the east wall (leaf lives in PortalDoor)
  stat.box(0.18, 2.55, 0.18, BRASS, 6.90, 1.275, -1.05); // north frame
  stat.box(0.18, 2.55, 0.18, BRASS, 6.90, 1.275, 0.45); // south frame
  stat.box(0.20, 0.24, 1.68, BRASS, 6.90, 2.52, -0.3); // lintel frame
  stat.box(0.18, 0.46, 0.46, DARK_WOOD, 6.92, 1.35, 0.9); // dial backing plaque

  // Dining table on east-south side (center x = 3.2, z = 1.4; clear of central aisle x = 0)
  const TX = 3.2;
  const TZ = 1.4;
  stat.box(1.8, 0.09, 1.2, WOOD, TX, 0.78, TZ); // tabletop
  for (const sx of [-0.78, 0.78]) {
    for (const sz of [-0.48, 0.48]) {
      stat.box(0.1, 0.74, 0.1, DARK_WOOD, TX + sx, 0.37, TZ + sz);
    }
  }
  // Clutter on table: stacked books, teacup, brass inkpot (away from interactable book at x=2.9, z=1.3)
  stat.box(0.28, 0.07, 0.22, BOOK_COLORS[2], TX + 0.5, 0.86, TZ - 0.3, 0.2);
  stat.box(0.26, 0.06, 0.2, BOOK_COLORS[3], TX + 0.48, 0.925, TZ - 0.28, -0.15);
  stat.box(0.22, 0.05, 0.18, BOOK_COLORS[4], TX + 0.51, 0.98, TZ - 0.31, 0.35);
  stat.cyl(0.06, 0.05, 0.09, 0xe8dfd0, TX + 0.42, 0.87, TZ + 0.28, 10);
  stat.cyl(0.05, 0.07, 0.1, BRASS, TX - 0.55, 0.875, TZ - 0.32, 8);
  colliders.push({ center: [TX, 0.41, TZ], size: [1.8, 0.82, 1.2] });

  // Warm woven rug on the hall floor (thin decorative layer, no collider)
  stat.box(4.6, 0.02, 3.2, RUG_MAIN, -1.8, 0.01, 1.1);
  stat.box(4.2, 0.025, 2.8, RUG_TRIM, -1.8, 0.012, 1.1);
  stat.box(3.8, 0.03, 2.4, RUG_MAIN, -1.8, 0.015, 1.1);

  // Corner book pile & low crate near south-east corner
  stat.box(0.65, 0.45, 0.55, WOOD, 5.8, 0.225, 4.2, 0.12);
  stat.box(0.32, 0.08, 0.24, BOOK_COLORS[0], 5.75, 0.49, 4.18, -0.2);
  stat.box(0.28, 0.07, 0.22, BOOK_COLORS[1], 5.78, 0.565, 4.2, 0.15);
  stat.box(0.26, 0.06, 0.2, BOOK_COLORS[2], 5.74, 0.63, 4.19, 0.4);

  // Hearth stew pot stand & pot body (static base; lid is the interactable!)
  const POT_X = -5.85;
  const POT_Z = 2.3;
  stat.cyl(0.26, 0.22, 0.32, 0x3b3835, POT_X, 0.24, POT_Z, 12); // cast-iron pot body
  stat.cyl(0.29, 0.29, 0.06, DARK_STONE, POT_X, 0.05, POT_Z, 10); // trivet

  group.add(stat.build('hall-static', 0x473222));

  // Magic door lintel gem (changes colour to match WORLD_DIAL[magicDoorState.dial]; pulses while preparing)
  const gemBaseColor = new THREE.Color(WORLD_DIAL[magicDoorState.dial].color);
  const gemMat = new THREE.MeshBasicMaterial({ color: gemBaseColor.clone() });
  const gemMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), gemMat);
  gemMesh.name = 'magic-door-gem';
  gemMesh.position.set(6.8, 2.52, -0.3);
  group.add(gemMesh);

  updaters.push((_dt, elapsed) => {
    gemBaseColor.setHex(WORLD_DIAL[magicDoorState.dial].color);
    if (door.worldReady()) {
      gemMat.color.copy(gemBaseColor);
    } else {
      const pulse = 0.8 + 0.2 * Math.sin((elapsed / 1.5) * Math.PI * 2);
      gemMat.color.copy(gemBaseColor).multiplyScalar(pulse);
    }
  });

  // ============================================================================
  // 2. INTERACTABLE 1: FIREPLACE (MAGICAL FLAME + LOGS + POINT LIGHT)
  // ============================================================================
  let fireLevel = 1;
  let decayTimer = 0;

  const fireGroup = new THREE.Group();
  fireGroup.name = 'hall-fireplace-interact';
  fireGroup.position.set(-6.35, 0.22, 1.0);

  const logs = new PieceCollector()
    .cyl(0.08, 0.09, 0.62, 0x4d301e, 0, 0.1, 0, 8, Math.PI / 2, 0.35)
    .cyl(0.075, 0.085, 0.58, 0x5c3822, 0.04, 0.15, 0.08, 8, Math.PI / 2, -0.42)
    .cyl(0.07, 0.08, 0.55, 0x442a1a, -0.05, 0.12, -0.07, 8, Math.PI / 2, 0.15)
    .sphere(0.14, 0xd45a1e, 0, 0.14, 0, 8)
    .build('fireplace-logs', 0x3a2012);
  fireGroup.add(logs);

  const flame = createFlameMesh();
  flame.mesh.position.set(0.05, 0.14, 0);
  fireGroup.add(flame.mesh);
  group.add(fireGroup);

  const fireLight = new THREE.PointLight(0xff8f3d, FIRE.intensityPerLevel[1], 16, 1.4);
  fireLight.name = 'fireplace-light';
  fireLight.position.set(-5.7, 1.15, 1.0);
  fireLight.castShadow = false;
  lights.push(fireLight);

  interactables.push({
    object: fireGroup,
    prompt: () => (fireLevel >= FIRE.maxLevel ? '火很旺了' : '添柴'),
    interact: () => {
      if (fireLevel < FIRE.maxLevel) fireLevel++;
      decayTimer = 0;
    },
  });

  updaters.push((dt, elapsed) => {
    if (fireLevel > 1) {
      decayTimer += dt;
      while (decayTimer >= FIRE.decaySeconds && fireLevel > 1) {
        decayTimer -= FIRE.decaySeconds;
        fireLevel--;
      }
      if (fireLevel === 1) decayTimer = 0;
    }
    const base = FIRE.intensityPerLevel[fireLevel];
    const flicker = 1 + 0.06 * Math.sin(elapsed * 11.3) + 0.04 * Math.sin(elapsed * 19.7);
    const breathGlow = currentBreath.active > 0 ? 1 + currentBreath.active * 0.16 * (currentBreath.value - 0.5) : 1;
    fireLight.intensity = base * flicker * breathGlow;
    flame.uniforms.uTime.value = elapsed;
    flame.uniforms.uScale.value = (0.65 + fireLevel * 0.35) * (currentBreath.active > 0 ? 1 + currentBreath.active * 0.1 * (currentBreath.value - 0.5) : 1);
  });

  // ============================================================================
  // 3. INTERACTABLE 2: COLOUR DIAL (BESIDE MAGIC DOOR)
  // ============================================================================
  const dialGroup = new THREE.Group();
  dialGroup.name = 'hall-colour-dial';
  dialGroup.position.set(6.82, 1.35, 0.9);

  // Build 4 coloured quadrant wedges on the dial wheel (facing -X into the hall)
  const dialCollector = new PieceCollector()
    .cyl(0.22, 0.22, 0.05, BRASS, 0, 0, 0, 16, 0, Math.PI / 2);
  WORLD_DIAL.forEach((w, idx) => {
    const a = (idx * Math.PI) / 2;
    dialCollector.box(0.06, 0.12, 0.12, w.color, -0.02, Math.cos(a) * 0.11, Math.sin(a) * 0.11);
  });
  dialCollector.cyl(0.05, 0.05, 0.09, DARK_WOOD, -0.03, 0, 0, 10, 0, Math.PI / 2);
  const dialWheel = dialCollector.build('dial-wheel', 0x5c4224);
  dialGroup.add(dialWheel);
  group.add(dialGroup);

  let dialAngle = magicDoorState.dial * (Math.PI / 2);
  let dialFrom = dialAngle;
  let dialTarget = dialAngle;
  let dialProgress = 1;
  const DIAL_DURATION = 0.35;
  dialWheel.rotation.x = dialAngle;

  interactables.push({
    object: dialGroup,
    prompt: () => (door.isOpen() ? '先关上门' : '转动转盘'),
    interact: () => {
      if (door.isOpen()) return;
      magicDoorState.dial = (magicDoorState.dial + 1) % WORLD_DIAL.length;
      gemBaseColor.setHex(WORLD_DIAL[magicDoorState.dial].color);
      gemMat.color.copy(gemBaseColor);
      dialFrom = dialAngle;
      dialTarget += Math.PI / 2;
      dialProgress = 0;
    },
  });

  updaters.push((dt) => {
    if (dialProgress < 1) {
      dialProgress = Math.min(1, dialProgress + dt / DIAL_DURATION);
      const s = dialProgress * dialProgress * (3 - 2 * dialProgress);
      dialAngle = dialFrom + (dialTarget - dialFrom) * s;
      dialWheel.rotation.x = dialAngle;
    }
  });

  // ============================================================================
  // 4. INTERACTABLE 3: BOOK ON TABLE (COVER OPENS 160 DEG)
  // ============================================================================
  const bookGroup = new THREE.Group();
  bookGroup.name = 'hall-table-book';
  bookGroup.position.set(TX - 0.35, 0.825, TZ - 0.05);
  bookGroup.rotation.y = 0.25;

  const bookBase = new PieceCollector()
    .box(0.28, 0.015, 0.36, 0x7a2f2a, 0, 0.008, 0) // back cover
    .box(0.25, 0.04, 0.33, 0xf0e4c8, 0.005, 0.035, 0) // page block
    .build('table-book-base', 0x4a201b);
  bookGroup.add(bookBase);

  const coverHinge = new THREE.Group();
  coverHinge.position.set(-0.14, 0.058, 0);
  const coverMesh = ownedMesh(new THREE.BoxGeometry(0.28, 0.016, 0.36), 0x8b342e, 'table-book-cover', 0x4a201b);
  coverMesh.position.set(0.14, 0, 0);
  coverHinge.add(coverMesh);
  bookGroup.add(coverHinge);
  group.add(bookGroup);

  const bookToggle = new Toggle(0.45, false);
  interactables.push({
    object: bookGroup,
    prompt: () => (bookToggle.open ? '合上书' : '翻开书'),
    interact: () => bookToggle.toggle(),
  });
  updaters.push((dt) => {
    bookToggle.update(dt);
    coverHinge.rotation.z = bookToggle.t * THREE.MathUtils.degToRad(160);
  });

  // ============================================================================
  // 5. INTERACTABLES 4, 5, 6: THREE HANGING COPPER POTS (COUPLED SWING)
  // ============================================================================
  const potSwings = [new Swing(1.2, 1.3), new Swing(1.1, 1.3), new Swing(1.3, 1.3)];
  const potPivots: THREE.Group[] = [];
  const potRadii = [0.15, 0.18, 0.14];

  for (let i = 0; i < 3; i++) {
    const pivot = new THREE.Group();
    pivot.name = `hall-copper-pot-${i}`;
    pivot.position.set(-6.62, 1.98, 3.1 + i * 0.5);
    const r = potRadii[i];
    const potMesh = new PieceCollector()
      .cyl(0.015, 0.015, 0.34, DARK_WOOD, 0, -0.17, 0, 6) // handle hanging from rail
      .cyl(r, r * 0.9, 0.08, COPPER, 0, -0.34 - r * 0.9, 0, 12, 0, Math.PI / 2) // pan body facing +X
      .cyl(r * 0.72, r * 0.72, 0.09, BRASS, 0.01, -0.34 - r * 0.9, 0, 10, 0, Math.PI / 2) // inner sheen
      .build(`copper-pot-mesh-${i}`, 0x5c341a);
    pivot.add(potMesh);
    group.add(pivot);
    potPivots.push(pivot);

    const idx = i;
    interactables.push({
      object: pivot,
      prompt: () => '碰一下铜锅',
      interact: () => {
        potSwings[idx].kick(4.6);
        if (idx > 0) potSwings[idx - 1].kick(1.5);
        if (idx < potSwings.length - 1) potSwings[idx + 1].kick(-1.5);
      },
    });
  }
  updaters.push((dt) => {
    for (let i = 0; i < 3; i++) {
      potSwings[i].update(dt);
      potPivots[i].rotation.x = potSwings[i].angle;
    }
  });

  // ============================================================================
  // 6. INTERACTABLE 7: HEARTH POT LID (LIFTS, TILTS, RISING STEAM PUFFS)
  // ============================================================================
  const lidGroup = new THREE.Group();
  lidGroup.name = 'hall-pot-lid';
  lidGroup.position.set(POT_X, 0.41, POT_Z);

  const lidMesh = new PieceCollector()
    .cyl(0.27, 0.28, 0.04, 0x45413d, 0, 0.02, 0, 12)
    .sphere(0.045, BRASS, 0, 0.075, 0, 8)
    .build('pot-lid-mesh', 0x2a2724);
  lidGroup.add(lidMesh);
  group.add(lidGroup);

  // Lightweight steam puffs visible when lid opens (merged or 3 small translucent spheres)
  const steamGroup = new THREE.Group();
  steamGroup.position.set(POT_X, 0.45, POT_Z);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xf4efe6, transparent: true, opacity: 0.45, depthWrite: false });
  const puffGeo = new THREE.SphereGeometry(0.08, 8, 6);
  const puffs: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const puff = new THREE.Mesh(puffGeo, steamMat);
    puff.visible = false;
    steamGroup.add(puff);
    puffs.push(puff);
  }
  group.add(steamGroup);

  const lidToggle = new Toggle(0.4, false);
  interactables.push({
    object: lidGroup,
    prompt: () => (lidToggle.open ? '盖上锅盖' : '掀开锅盖'),
    interact: () => lidToggle.toggle(),
  });
  updaters.push((dt, elapsed) => {
    lidToggle.update(dt);
    const t = lidToggle.t;
    lidGroup.position.y = 0.41 + t * 0.24;
    lidGroup.position.z = POT_Z + t * 0.1;
    lidGroup.rotation.x = t * 0.55;
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      p.visible = t > 0.15;
      if (p.visible) {
        const phase = (elapsed * 0.7 + i / puffs.length) % 1;
        p.position.set(Math.sin(elapsed * 2 + i * 2) * 0.06, phase * 0.65, Math.cos(elapsed * 1.7 + i) * 0.05);
        const sc = (0.5 + phase * 0.9) * t * (1 - phase * 0.6);
        p.scale.setScalar(Math.max(0.01, sc));
      }
    }
  });

  // ============================================================================
  // 7. INTERACTABLE 8: CHAIR (SLIDES OUT 0.5 m, NO COLLIDER)
  // ============================================================================
  const chairX0 = TX - 1.05;
  const chairGroup = new THREE.Group();
  chairGroup.name = 'hall-chair';
  chairGroup.position.set(chairX0, 0, TZ);

  const chairMesh = new PieceCollector()
    .box(0.46, 0.06, 0.46, WOOD, 0, 0.46, 0) // seat
    .box(0.06, 0.46, 0.06, DARK_WOOD, -0.19, 0.23, -0.19)
    .box(0.06, 0.46, 0.06, DARK_WOOD, 0.19, 0.23, -0.19)
    .box(0.06, 0.46, 0.06, DARK_WOOD, -0.19, 0.23, 0.19)
    .box(0.06, 0.46, 0.06, DARK_WOOD, 0.19, 0.23, 0.19)
    .box(0.06, 0.52, 0.06, DARK_WOOD, -0.19, 0.74, -0.19) // back posts
    .box(0.06, 0.52, 0.06, DARK_WOOD, -0.19, 0.74, 0.19)
    .box(0.05, 0.28, 0.42, WOOD, -0.19, 0.82, 0) // backrest
    .build('hall-chair-mesh', 0x452c1b);
  chairGroup.add(chairMesh);
  group.add(chairGroup);

  const chairToggle = new Toggle(0.45, false);
  interactables.push({
    object: chairGroup,
    prompt: () => (chairToggle.open ? '推回椅子' : '拉开椅子'),
    interact: () => chairToggle.toggle(),
  });
  updaters.push((dt) => {
    chairToggle.update(dt);
    chairGroup.position.x = chairX0 - chairToggle.t * 0.5;
  });

  // ============================================================================
  // 8. INTERACTABLE 9: WALL CLOCK (SWINGING PENDULUM)
  // ============================================================================
  const clockGroup = new THREE.Group();
  clockGroup.name = 'hall-wall-clock';
  clockGroup.position.set(6.88, 2.0, -2.35);

  const clockCase = new PieceCollector()
    .box(0.18, 0.62, 0.42, DARK_WOOD, 0, 0, 0)
    .cyl(0.16, 0.16, 0.04, 0xf2e8cf, -0.09, 0.08, 0, 14, 0, Math.PI / 2) // clock face
    .box(0.03, 0.12, 0.02, 0x2d241c, -0.115, 0.13, 0) // minute hand
    .box(0.03, 0.02, 0.09, 0x2d241c, -0.115, 0.08, 0.04) // hour hand
    .build('wall-clock-case', 0x3b2618);
  clockGroup.add(clockCase);

  const pendulumPivot = new THREE.Group();
  pendulumPivot.position.set(-0.08, -0.26, 0);
  const pendulumMesh = new PieceCollector()
    .cyl(0.012, 0.012, 0.44, BRASS, 0, -0.22, 0, 6)
    .cyl(0.075, 0.075, 0.03, BRASS, 0, -0.45, 0, 12, 0, Math.PI / 2)
    .build('wall-clock-pendulum', 0x5c4220);
  pendulumPivot.add(pendulumMesh);
  clockGroup.add(pendulumPivot);
  group.add(clockGroup);

  const clockSwing = new Swing(0.85, 0.45);
  interactables.push({
    object: clockGroup,
    prompt: () => '拨一下钟摆',
    interact: () => clockSwing.kick(2.8),
  });
  updaters.push((dt) => {
    clockSwing.update(dt);
    pendulumPivot.rotation.x = clockSwing.angle;
  });

  // ============================================================================
  // 9. INTERACTABLE 10: HEARTH BENCH (SIT BY THE FIREPLACE, W4)
  // ============================================================================
  const hearthBench = buildWoodenBench({
    name: 'hall-hearth-bench',
    x: -4.2,
    y: 0,
    z: 1.0,
    yaw: Math.PI / 2,
    length: 1.35,
    depth: 0.42,
    seatHeight: 0.44,
    backrest: false,
    woodColor: WOOD,
    legColor: DARK_WOOD,
    outlineColor: 0x3b2618,
  });
  group.add(hearthBench.mesh);
  colliders.push(hearthBench.collider);
  interactables.push(
    createSeat({
      id: 'hall-hearth',
      object: hearthBench.mesh,
      seatPos: new THREE.Vector3(-4.2, 0.44, 1.0),
      yaw: Math.PI / 2, // faces -X toward the warm fireplace
      pitch: -0.05,
      standPos: new THREE.Vector3(-3.3, 0, 1.0),
      onSit: door.sit,
      isSitting: door.isSitting,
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
