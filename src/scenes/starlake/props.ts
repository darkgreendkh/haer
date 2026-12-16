import * as THREE from 'three';
import { cue } from '../../audio/cue';
import { STARLAKE } from '../../config';
import { currentBreath } from '../../core/BreathRhythm';
import { mulberry32 } from '../../core/random';
import { loadWorldMemory, patchWorldMemory } from '../../core/settings';
import { windUniforms } from '../../core/WindField';
import type { Interactable } from '../../interact/Interactable';
import { Swing } from '../../interact/behaviours';
import { buildWoodenBench, createSeat, type SeatSpec } from '../../player/Seat';
import { disposeObject3D } from '../../render/dispose';
import { PieceCollector, ownedMesh } from '../../render/meshUtil';
import { addOutline } from '../../render/outline';
import { createPaintedMaterial } from '../../render/painted';
import type { SkyUniforms } from '../grassland/sky';
import type { Box } from '../interior/layout';
import type { RoomBuild } from '../RoomBuild';
import { cappedSwing, smooth } from '../world/propKit';
import type { RippleRings } from '../world/ripples';
import type { StarlakeLayout } from './layout';

const COLORS = {
  wood: 0x7d5e42,
  woodDark: 0x4a3426,
  woodLight: 0xa07d55,
  rope: 0xc9b086,
  iron: 0x3b3f46,
  brass: 0xb08d4a,
  stone: 0x8a847b,
  hull: 0x6e4a32,
  hullTrim: 0x4f6a7a,
  net: 0x5c736b,
  float: 0xd9774a,
  chime: 0x9fb4bf,
};

/** Unlit lantern glass: dim, well under the bloom threshold. */
const LANTERN_OFF = new THREE.Color(0x4d4032);
/** Lit lantern glass: warm, linear luminance about 1.0, above the 0.85 bloom threshold. */
const LANTERN_ON = new THREE.Color(0xffd08a).multiplyScalar(1.5);
/** Lantern frames' outline colour. */
const LANTERN_INK = 0x22252a;
/** Lantern posts stand this high above the deck; the lantern sits on top. */
const POST_TOP = 1.3;
/** Glass centre above the post top. */
const GLASS_Y = 0.19;

/** Rope pull on the boat: a critically damped spring of this natural frequency (1/s). */
const BOAT_OMEGA = 0.75;
/** How far a push sends the boat out along the jetty before the rope brings it back (metres). */
const BOAT_DRIFT = 3;
/** Speed of a push from the mooring: a critically damped spring from rest peaks at v0 / (omega e). */
const BOAT_PUSH = BOAT_DRIFT * BOAT_OMEGA * Math.E;
/** The boat can be pushed again once it is back within this distance of its mooring. */
const BOAT_READY = 0.5;
/** While it moves faster than this (m/s) the bow leaves a ripple every BOAT_RIPPLE_EVERY seconds. */
const BOAT_MOVING = 0.2;
const BOAT_RIPPLE_EVERY = 0.6;
/**
 * Moored alongside the jetty's east side near the tip, bow toward the lake: hull centre this far out from the deck
 * edge and this far in from the tip (the hull is 1.2 m wide and about 3.3 m long), within reach of the deck.
 */
const BOAT_ALONGSIDE = 0.8;
const BOAT_FROM_TIP = 1.6;

const STONES = 3;
/** Seconds a skipping stone takes to slide on and sink after its last bounce. */
const SINK_TIME = 0.6;
/** Ripple strength of a skipping stone's first bounce; each later bounce is weaker. */
const STONE_SPLASH = 0.9;

/** The telescope looks out over the lake to the south-west, away from the moon (azimuth atan2(z, x)). */
const SCOPE_AZIMUTH = -2.0;
const SCOPE_REST = 0.08;
const SCOPE_UP = 0.62;
const SCOPE_RAISE = 1;
const SCOPE_METEOR = 2;
const SCOPE_LOWER = 0.8;
const SCOPE_TOTAL = SCOPE_RAISE + SCOPE_METEOR + SCOPE_LOWER;

/** Wind-chime tubes: lengths (m); each swings at its own frequency, the kicks alternate in sign. */
const CHIME_TUBES = [0.42, 0.34, 0.5, 0.3, 0.46];
/** One tap swings a tube about this far (rad); a tube still swinging more than this ignores further taps. */
const CHIME_KICK = 0.3;

/**
 * The starlit lake's interactables: four jetty lanterns (each lights its own glint on the lake), a moored boat that
 * drifts out when pushed and is pulled back by its rope, a pile of flat stones to skip (three at most in flight),
 * a telescope that shows a meteor where it points, a wind chime under the boathouse eave. Lanterns only change
 * material colour (no lights). The lantern posts and the tripod have colliders; the moving boat, chime and telescope
 * tube do not. The clutter by the boathouse is buildStarlakeClutter.
 */
export function createStarlakeProps(layout: StarlakeLayout, fx: {
  sky: SkyUniforms;
  lake: { setGlint(i: number, pos: THREE.Vector3, intensity: number): void };
  ripples: RippleRings;
  sit?: (seat: SeatSpec) => void;
  isSitting?: () => boolean;
}): RoomBuild {
  const group = new THREE.Group();
  group.name = 'starlake-props';
  const interactables: Interactable[] = [];
  const colliders: Box[] = [];
  const updaters: Array<(dt: number, elapsed: number) => void> = [];

  const { from, to, width, deckY } = layout.jetty;
  const [jx, jFromZ] = from;
  const jToZ = to[1];
  const halfW = width / 2;
  const { x1: bx1, z0: bz0, floorY: fy, wallHeight: wh } = layout.boathouse;
  const waterY = layout.waterY;
  const posts = new PieceCollector();

  // ==========================================================================
  // Jetty lanterns: four, on posts along both sides over the water
  // ==========================================================================
  const lanternSpots: Array<[number, number]> = [
    [-1, jToZ + 2.7],
    [1, jToZ + 2.7],
    [-1, jToZ + 7.7],
    [1, jToZ + 7.7],
  ];
  // One frame geometry for all four (each lantern still owns its materials).
  const frame = new PieceCollector().box(0.26, 0.04, 0.26, COLORS.iron, 0, 0.02, 0);
  for (const [cx, cz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    frame.box(0.025, 0.3, 0.025, COLORS.iron, cx * 0.105, GLASS_Y, cz * 0.105);
  }
  const firstFrame = frame
    .add(new THREE.ConeGeometry(0.2, 0.14, 4), COLORS.iron, 0, 0.41, 0, Math.PI / 4)
    .add(new THREE.TorusGeometry(0.045, 0.01, 4, 8), COLORS.iron, 0, 0.51, 0)
    .build('starlake-lantern-frame-0', LANTERN_INK, false);
  lanternSpots.forEach(([side, z], i) => {
    const x = jx + side * (halfW - 0.05);
    const postY = deckY + (POST_TOP - 0.3) / 2;
    posts.cyl(0.08, 0.1, POST_TOP + 0.3, COLORS.woodDark, x, postY, z, 7);
    colliders.push({ center: [x, postY, z], size: [0.2, POST_TOP + 0.3, 0.2] });

    const lantern = new THREE.Group();
    lantern.name = `starlake-lantern-${i}`;
    lantern.position.set(x, deckY + POST_TOP, z);
    let frameMesh = firstFrame;
    if (i > 0) {
      frameMesh = new THREE.Mesh(firstFrame.geometry, createPaintedMaterial({ vertexColors: true }));
      frameMesh.name = `starlake-lantern-frame-${i}`;
      frameMesh.castShadow = false;
      frameMesh.receiveShadow = true;
      addOutline(frameMesh, new THREE.Color(LANTERN_INK));
    }
    lantern.add(frameMesh);
    const glassMat = new THREE.MeshBasicMaterial({ color: LANTERN_OFF.clone() });
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.18), glassMat);
    glass.name = `starlake-lantern-glass-${i}`;
    glass.position.y = GLASS_Y;
    glass.castShadow = false;
    glass.receiveShadow = false;
    lantern.add(glass);
    group.add(lantern);

    const glintAt = new THREE.Vector3(x, deckY + POST_TOP + GLASS_Y, z);
    const saved = loadWorldMemory();
    let lit = saved.starlakeLanterns[i] === true;
    if (lit) {
      glassMat.color.copy(LANTERN_ON);
      fx.lake.setGlint(i, glintAt, 1);
    }
    interactables.push({
      object: lantern,
      prompt: () => (lit ? '熄灭灯笼' : '点亮灯笼'),
      interact: () => {
        lit = !lit;
        glassMat.color.copy(lit ? LANTERN_ON : LANTERN_OFF);
        fx.lake.setGlint(i, glintAt, lit ? 1 : 0);
        const next = [...loadWorldMemory().starlakeLanterns];
        next[i] = lit;
        patchWorldMemory({ starlakeLanterns: next });
      },
    });
    // H1: while seated, lit lanterns softly breathe on the 10-second calm rhythm.
    updaters.push(() => {
      if (!lit) return;
      if (currentBreath.active > 0) {
        const pulse = 1 + currentBreath.active * 0.22 * (currentBreath.value - 0.5);
        glassMat.color.copy(LANTERN_ON).multiplyScalar(pulse);
        fx.lake.setGlint(i, glintAt, pulse);
      } else {
        glassMat.color.copy(LANTERN_ON);
        fx.lake.setGlint(i, glintAt, 1);
      }
    });
  });

  // ==========================================================================
  // The boat: moored alongside the jetty near its tip, tied to a cleat on the deck
  // ==========================================================================
  const boat = new THREE.Group();
  boat.name = 'starlake-boat';
  const mooring = new THREE.Vector3(jx + halfW + BOAT_ALONGSIDE, waterY - 0.02, jToZ + BOAT_FROM_TIP);
  const cleatAt = new THREE.Vector3(jx + 0.75, deckY, mooring.z + 1.7);
  const cleat = new PieceCollector()
    .box(0.32, 0.06, 0.1, COLORS.iron, cleatAt.x, deckY + 0.1, cleatAt.z)
    .box(0.05, 0.08, 0.05, COLORS.iron, cleatAt.x - 0.08, deckY + 0.04, cleatAt.z)
    .box(0.05, 0.08, 0.05, COLORS.iron, cleatAt.x + 0.08, deckY + 0.04, cleatAt.z)
    .torus(0.17, 0.045, COLORS.rope, cleatAt.x - 0.3, deckY + 0.045, cleatAt.z + 0.05, Math.PI / 2)
    .torus(0.13, 0.04, COLORS.rope, cleatAt.x - 0.3, deckY + 0.12, cleatAt.z + 0.05, Math.PI / 2)
    .build('starlake-boat-cleat', 0x2b2520, false);
  const rope = new THREE.Mesh(
    new THREE.BoxGeometry(0.035, 0.035, 1).translate(0, 0, 0.5),
    createPaintedMaterial({ color: COLORS.rope }),
  );
  rope.name = 'starlake-boat-rope';
  rope.castShadow = false;
  rope.position.set(cleatAt.x, deckY + 0.12, cleatAt.z);
  const hullPivot = new THREE.Group();
  hullPivot.position.copy(mooring);
  const hull = new PieceCollector()
    .box(1.0, 0.28, 2.6, COLORS.hull, 0, 0.1, 0.1)
    .box(0.1, 0.32, 2.7, COLORS.hullTrim, -0.55, 0.3, 0.1)
    .box(0.1, 0.32, 2.7, COLORS.hullTrim, 0.55, 0.3, 0.1)
    .box(1.2, 0.34, 0.1, COLORS.hullTrim, 0, 0.3, 1.45)
    .box(0.78, 0.36, 0.78, COLORS.hull, 0, 0.28, -1.25, Math.PI / 4)
    .box(1.0, 0.06, 0.25, COLORS.wood, 0, 0.36, 0.55)
    .box(1.0, 0.06, 0.25, COLORS.wood, 0, 0.36, -0.45)
    .cyl(0.03, 0.03, 2.2, COLORS.woodLight, 0.28, 0.42, 0.1, 6, Math.PI / 2)
    .build('starlake-boat-hull', 0x2b1d14);
  hullPivot.add(hull);
  boat.add(cleat, rope, hullPivot);
  group.add(boat);
  const sternTie = new THREE.Vector3(mooring.x, mooring.y + 0.45, mooring.z + 1.4);
  rope.lookAt(sternTie);

  /** Distance out from the mooring along the jetty (toward -Z) and its rate. */
  let boatOut = 0;
  let boatSpeed = 0;
  let lastBoatRipple = -Infinity;
  const boatRoll = new Swing(0.55, 0.6);
  interactables.push({
    object: boat,
    prompt: () => (boatOut > BOAT_READY ? null : '推一下小船'),
    interact: () => {
      if (boatOut > BOAT_READY) return;
      // Scaled down by how far out it still is, so a push never sends it much past BOAT_DRIFT.
      boatSpeed = BOAT_PUSH * (1 - boatOut / BOAT_DRIFT);
      boatRoll.kick(0.7);
    },
  });
  updaters.push((dt, elapsed) => {
    if (boatOut !== 0 || boatSpeed !== 0) {
      // Exact critically damped step: s(t) = (s0 + (v0 + w s0) t) e^(-w t).
      const e = Math.exp(-BOAT_OMEGA * dt);
      const c = boatSpeed + BOAT_OMEGA * boatOut;
      boatOut = (boatOut + c * dt) * e;
      boatSpeed = (boatSpeed - BOAT_OMEGA * c * dt) * e;
      if (Math.abs(boatOut) < 1e-4 && Math.abs(boatSpeed) < 1e-4) boatOut = boatSpeed = 0;
    }
    boatRoll.update(dt);
    const z = mooring.z - boatOut;
    hullPivot.position.set(mooring.x, mooring.y + 0.025 * Math.sin(elapsed * 1.1), z);
    hullPivot.rotation.z = 0.025 * Math.sin(elapsed * 0.8 + 0.6) + boatRoll.angle;
    hullPivot.rotation.x = -0.012 * boatSpeed;
    sternTie.set(mooring.x, mooring.y + 0.45, z + 1.4);
    rope.scale.z = rope.position.distanceTo(sternTie);
    rope.lookAt(sternTie);
    if (Math.abs(boatSpeed) > BOAT_MOVING && elapsed - lastBoatRipple >= BOAT_RIPPLE_EVERY) {
      lastBoatRipple = elapsed;
      fx.ripples.spawn(mooring.x, z - 1.8, 0.7);
    }
  });

  // ==========================================================================
  // Skipping stones: a little pile on the shore by the jetty's land end
  // ==========================================================================
  const pileX = jx + 2.5;
  const pileZ = jFromZ - 1.4;
  const pileY = layout.landHeightAt(pileX, pileZ);
  const pile = new THREE.Group();
  pile.name = 'starlake-stones';
  const pieces = new PieceCollector();
  const flatStone = (r: number, color: number, x: number, y: number, z: number, rotY: number): void => {
    pieces.add(new THREE.SphereGeometry(r, 8, 6).scale(1, 0.38, 0.75), color, pileX + x, pileY + y, pileZ + z, rotY);
  };
  flatStone(0.14, COLORS.stone, 0, 0.04, 0, 0.3);
  flatStone(0.12, 0x76716a, 0.18, 0.04, 0.08, 1.2);
  flatStone(0.13, 0x9a948a, -0.15, 0.04, 0.1, 2.1);
  flatStone(0.11, 0x6f6a63, 0.05, 0.1, -0.02, 0.8);
  flatStone(0.1, 0x8f897f, -0.02, 0.15, 0.04, 2.6);
  flatStone(0.12, 0x7d776f, 0.1, 0.04, -0.17, 1.7);
  pile.add(pieces.build('starlake-stone-pile', 0x3f3c38));
  group.add(pile);

  interface Hop { from: THREE.Vector3; to: THREE.Vector3; peak: number; duration: number }
  interface Stone { mesh: THREE.Mesh; busy: boolean; hops: Hop[]; hop: number; t: number; sinkDir: THREE.Vector2 }
  const stones: Stone[] = [];
  for (let i = 0; i < STONES; i++) {
    const mesh = ownedMesh(new THREE.SphereGeometry(0.07, 8, 6).scale(1, 0.4, 0.8), COLORS.stone, `starlake-skipping-stone-${i}`, undefined, false);
    mesh.visible = false;
    group.add(mesh);
    stones.push({ mesh, busy: false, hops: [], hop: 0, t: 0, sinkDir: new THREE.Vector2() });
  }
  const stoneRng = mulberry32(STARLAKE.seed + 71);

  const throwStone = (stone: Stone): void => {
    const heading = Math.atan2(-1, 0.28) + (stoneRng() - 0.5) * 0.24;
    const dx = Math.cos(heading);
    const dz = Math.sin(heading);
    const bounces = 3 + Math.floor(stoneRng() * 3);
    let len = 4.2 + stoneRng() * 0.8;
    const launch = new THREE.Vector3(pileX + 0.1, pileY + 1.3, pileZ - 1.0);
    stone.hops = [];
    let at = launch;
    for (let k = 0; k < bounces; k++) {
      const land = new THREE.Vector3(at.x + dx * len, waterY, at.z + dz * len);
      stone.hops.push(k === 0
        ? { from: at, to: land, peak: 0.5, duration: 0.55 }
        : { from: at, to: land, peak: 0.1 * len + 0.05, duration: 0.16 + 0.07 * len });
      at = land;
      len *= 0.62;
    }
    stone.sinkDir.set(dx, dz);
    stone.hop = 0;
    stone.t = 0;
    stone.busy = true;
    stone.mesh.position.copy(launch);
    stone.mesh.visible = true;
  };

  interactables.push({
    object: pile,
    prompt: () => (stones.some((s) => !s.busy) ? '打个水漂' : null),
    interact: () => {
      const free = stones.find((s) => !s.busy);
      if (free) throwStone(free);
    },
  });
  updaters.push((dt) => {
    for (const s of stones) {
      if (!s.busy) continue;
      s.t += dt;
      s.mesh.rotation.y += 18 * dt;
      // Finish every hop that has landed this frame: one ripple per bounce.
      while (s.hop < s.hops.length && s.t >= s.hops[s.hop].duration) {
        const h = s.hops[s.hop];
        s.t -= h.duration;
        fx.ripples.spawn(h.to.x, h.to.z, STONE_SPLASH * Math.pow(0.85, s.hop));
        cue('skip');
        s.hop++;
      }
      if (s.hop < s.hops.length) {
        const h = s.hops[s.hop];
        const u = s.t / h.duration;
        s.mesh.position.lerpVectors(h.from, h.to, u);
        s.mesh.position.y += h.peak * 4 * u * (1 - u);
        continue;
      }
      // Out of bounces: it slides a little further and sinks.
      const last = s.hops[s.hops.length - 1].to;
      const u = Math.min(1, s.t / SINK_TIME);
      s.mesh.position.set(last.x + s.sinkDir.x * 0.25 * u, waterY - 0.4 * u, last.z + s.sinkDir.y * 0.25 * u);
      if (s.t >= SINK_TIME) {
        s.busy = false;
        s.mesh.visible = false;
      }
    }
  });

  // ==========================================================================
  // Telescope on a tripod by the jetty's land end
  // ==========================================================================
  const scopeX = jx - 2.5;
  const scopeZ = jFromZ - 1.0;
  const scopeY = layout.landHeightAt(scopeX, scopeZ);
  const scope = new THREE.Group();
  scope.name = 'starlake-telescope';
  scope.position.set(scopeX, scopeY, scopeZ);
  const tripod = new PieceCollector();
  const legLen = Math.hypot(0.42, 1.15);
  const legTilt = Math.atan2(0.42, 1.15);
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI * 2) / 3 + 0.3;
    tripod.add(new THREE.CylinderGeometry(0.022, 0.03, legLen, 5), COLORS.wood, 0.21 * Math.cos(a), 0.575, 0.21 * Math.sin(a), -a, 0, legTilt);
  }
  tripod.box(0.14, 0.08, 0.14, COLORS.woodDark, 0, 1.17, 0);
  scope.add(tripod.build('starlake-telescope-tripod', 0x2b1d14));
  colliders.push({ center: [scopeX, scopeY + 0.6, scopeZ], size: [0.7, 1.2, 0.7] });

  const scopeYaw = new THREE.Group();
  scopeYaw.position.y = 1.24;
  scopeYaw.rotation.y = Math.atan2(-Math.cos(SCOPE_AZIMUTH), -Math.sin(SCOPE_AZIMUTH)); // local -Z toward the azimuth
  const scopeTilt = new THREE.Group();
  scopeTilt.rotation.x = SCOPE_REST;
  const tube = new PieceCollector()
    .cyl(0.05, 0.075, 0.95, COLORS.brass, 0, 0, -0.2, 10, Math.PI / 2)
    .cyl(0.085, 0.085, 0.16, COLORS.woodDark, 0, 0, -0.62, 10, Math.PI / 2)
    .cyl(0.06, 0.06, 0.05, COLORS.woodDark, 0, 0, 0.1, 10, Math.PI / 2)
    .cyl(0.025, 0.03, 0.16, COLORS.iron, 0, 0, 0.34, 8, Math.PI / 2)
    .build('starlake-telescope-tube', 0x3d2e14);
  scopeTilt.add(tube);
  scopeYaw.add(scopeTilt);
  scope.add(scopeYaw);
  group.add(scope);

  const meteor = fx.sky.uMeteor.value as THREE.Vector4;
  let scopeT = Infinity;
  interactables.push({
    object: scope,
    prompt: () => (scopeT < SCOPE_TOTAL ? null : '看看星星'),
    interact: () => {
      if (scopeT < SCOPE_TOTAL) return;
      scopeT = 0;
    },
  });
  updaters.push((dt) => {
    if (scopeT >= SCOPE_TOTAL) return;
    scopeT += dt;
    const t = scopeT;
    let lift: number;
    if (t < SCOPE_RAISE) lift = smooth(t / SCOPE_RAISE);
    else if (t < SCOPE_RAISE + SCOPE_METEOR) lift = 1;
    else lift = 1 - smooth((t - SCOPE_RAISE - SCOPE_METEOR) / SCOPE_LOWER);
    scopeTilt.rotation.x = SCOPE_REST + (SCOPE_UP - SCOPE_REST) * lift;
    const streak = (t - SCOPE_RAISE) / SCOPE_METEOR;
    if (streak >= 0 && streak < 1) meteor.set(SCOPE_AZIMUTH, SCOPE_UP, streak, 1);
    else meteor.w = 0;
  });

  // ==========================================================================
  // Wind chime under the boathouse's east eave
  // ==========================================================================
  const chime = new THREE.Group();
  chime.name = 'starlake-wind-chime';
  chime.position.set(bx1 + 0.28, fy + wh - 0.22, bz0 + 1.3);
  chime.add(new PieceCollector()
    .cyl(0.012, 0.012, 0.14, COLORS.iron, 0, 0.07, 0, 5)
    .cyl(0.11, 0.11, 0.03, COLORS.wood, 0, -0.06, 0, 10)
    .cyl(0.006, 0.006, 0.42, COLORS.rope, 0, -0.28, 0, 4)
    .cyl(0.04, 0.04, 0.02, COLORS.woodLight, 0, -0.36, 0, 8)
    .box(0.07, 0.16, 0.006, 0xd8cfb8, 0, -0.56, 0)
    .build('starlake-chime-top', 0x2b1d14, false));
  const chimeMat = createPaintedMaterial({ color: COLORS.chime });
  const chimeTubes = CHIME_TUBES.map((len, k) => {
    const a = (k * Math.PI * 2) / CHIME_TUBES.length;
    const pivot = new THREE.Group();
    pivot.position.set(0.075 * Math.cos(a), -0.08, 0.075 * Math.sin(a));
    const tubeGeo = new THREE.CylinderGeometry(0.016, 0.016, len, 6).translate(0, -len / 2 - 0.04, 0);
    const mesh = new THREE.Mesh(tubeGeo, chimeMat);
    mesh.name = `starlake-chime-tube-${k}`;
    mesh.castShadow = false;
    pivot.add(mesh);
    chime.add(pivot);
    const hz = 1.15 + 0.17 * k;
    // The kicks alternate in sign; a tube already swinging a full tap's worth ignores the tap.
    return { pivot, axis: a, swing: cappedSwing(hz, 0.8, CHIME_KICK, k % 2 === 0 ? 1 : -1) };
  });
  group.add(chime);

  interactables.push({
    object: chime,
    prompt: () => '碰一下风铃',
    interact: () => {
      for (const t of chimeTubes) t.swing.kick();
    },
  });
  updaters.push((dt, elapsed) => {
    const gust = 0.65 + 0.85 * windUniforms.uMacroGust.value;
    for (let k = 0; k < chimeTubes.length; k++) {
      const t = chimeTubes[k];
      t.swing.update(dt);
      const angle = t.swing.angle + 0.03 * gust * Math.sin(elapsed * 0.9 + k * 1.3);
      t.pivot.rotation.set(angle * Math.cos(t.axis), 0, angle * Math.sin(t.axis));
    }
  });

  // ==========================================================================
  // Boathouse front bench facing out across the moonlit lake (W4)
  // ==========================================================================
  const benchX = -2.5;
  const benchZ = bz0 - 0.36;
  const lakeBench = buildWoodenBench({
    name: 'starlake-bench',
    x: benchX,
    y: fy,
    z: benchZ,
    yaw: 0, // faces -Z across the lake, jetty lanterns and moon
    length: 1.5,
    depth: 0.42,
    seatHeight: 0.45,
    backrest: true,
    woodColor: COLORS.wood,
    legColor: COLORS.woodDark,
    outlineColor: 0x2b1d14,
  });
  group.add(lakeBench.mesh);
  colliders.push(lakeBench.collider);
  interactables.push(
    createSeat({
      id: 'starlake-shore',
      object: lakeBench.mesh,
      seatPos: new THREE.Vector3(benchX, fy + 0.45, benchZ),
      yaw: 0,
      pitch: 0.05,
      standPos: new THREE.Vector3(benchX, fy, benchZ - 1.05),
      onSit: fx.sit,
      isSitting: fx.isSitting,
    }),
  );

  group.add(posts.build('starlake-lantern-posts', 0x2b1d14));

  return {
    group,
    interactables,
    lights: [],
    colliders,
    update(dt: number, elapsed: number) {
      for (let i = 0; i < updaters.length; i++) updaters[i](dt, elapsed);
    },
    dispose() {
      disposeObject3D(group);
    },
  };
}

/**
 * Static clutter by the boathouse, not interactable: a barrel and a rope coil at the west corner, a fishing net on
 * the west wall, two oars drying against the east wall. (The front-window bench lives in createStarlakeProps as a seat.)
 */
export function buildStarlakeClutter(layout: StarlakeLayout): { mesh: THREE.Mesh; colliders: Box[] } {
  const { x0: bx0, x1: bx1, z0: bz0, floorY: fy } = layout.boathouse;
  const clutter = new PieceCollector();
  const colliders: Box[] = [];
  // Barrel and rope coil at the west corner.
  const barrelX = bx0 - 0.55;
  const barrelZ = bz0 + 0.7;
  clutter.cyl(0.28, 0.3, 0.8, COLORS.woodDark, barrelX, fy + 0.4, barrelZ, 9);
  clutter.cyl(0.3, 0.3, 0.04, COLORS.iron, barrelX, fy + 0.18, barrelZ, 9);
  clutter.cyl(0.3, 0.3, 0.04, COLORS.iron, barrelX, fy + 0.62, barrelZ, 9);
  colliders.push({ center: [barrelX, fy + 0.42, barrelZ], size: [0.62, 0.84, 0.62] });
  clutter.torus(0.24, 0.06, COLORS.rope, bx0 - 0.6, fy + 0.06, bz0 - 0.45, Math.PI / 2);
  clutter.torus(0.18, 0.05, COLORS.rope, bx0 - 0.6, fy + 0.15, bz0 - 0.45, Math.PI / 2);
  // Fishing net hung on the west wall (clear of its window), floats along the bottom.
  clutter.box(0.04, 1.1, 1.0, COLORS.net, bx0 - 0.03, fy + 1.45, bz0 + 1.6, 0, 0.05);
  for (let k = 0; k < 4; k++) clutter.sphere(0.05, COLORS.float, bx0 - 0.07, fy + 0.92, bz0 + 1.2 + k * 0.27, 6);
  // Two oars leaning on the east wall to dry, behind the chime.
  for (const oz of [4.3, 4.7]) {
    const z = bz0 + oz;
    clutter.box(0.06, 2.0, 0.06, COLORS.woodLight, bx1 + 0.3, fy + 1.1, z, 0, 0, 0.18);
    clutter.box(0.04, 0.55, 0.17, COLORS.woodLight, bx1 + 0.45, fy + 0.3, z, 0, 0, 0.18);
  }
  return { mesh: clutter.build('starlake-clutter', 0x2b1d14), colliders };
}
