import * as THREE from 'three';
import type { Collider, RigidBody } from '@dimforge/rapier3d-compat';
import { CASTLE, INTERIOR, PLAYER } from '../../../config';
import type { SpawnPoint } from '../../../core/GameScene';
import type { Interactable } from '../../../interact/Interactable';
import { Toggle } from '../../../interact/behaviours';
import type { PhysicsWorld } from '../../../physics/PhysicsWorld';
import type { HeightFn } from '../terrain';
import { BARREL_PART, type Blueprint, createBlueprint } from './blueprint';
import { type BrainOutput, CastleBrain, type CastleMode } from './brain';
import { castleState } from './castleState';
import { Gait, type LegFrame, solveTwoBone } from './legs';
import { type CastleModel, FOOT_COLLIDER, HULL_EXP, createCastleModel, hullProfile } from './model';
import { castleRoute } from './route';
import { type Steam, createSteam } from './steam';

/** Leg index -> hull-local side signs (x: left -1 / right +1, z: front -1 / hind +1). 0 LF, 1 RF, 2 LH, 3 RH. */
const LEG_SX = [-1, 1, -1, 1];
const LEG_SZ = [-1, -1, 1, 1];
const WIND = new THREE.Vector3(0.6, 0, 0.2);
const TILT_MAX = THREE.MathUtils.degToRad(CASTLE.bodyTiltMaxDeg);
/** Stair boxes reach this far below the bottom of the flight, so sloped ground never shows a gap under them. */
const STAIR_SKIRT = 0.3;
/** Exit spawn: this far in front of the bottom step. */
const EXIT_GAP = 1;
/** Hull convex-hull collider: ring heights (fractions of the hull height) and points per ring. */
const HULL_RINGS = [0, 0.25, 0.55, 0.8, 1];
const HULL_RING_POINTS = 24;

export interface StairFlight {
  steps: number;
  rise: number;
}

interface LegBodies { thigh: RigidBody; shin: RigidBody; foot: RigidBody; thighCol: Collider; shinCol: Collider }

const _p = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _hint = new THREE.Vector3();
const _ground = [0, 0, 0, 0];
const _local = { x: 0, z: 0 };

/**
 * The walking castle: a CastleBrain drives speed, crouch and stairs; the hull follows castleRoute; four IK legs
 * walk a wave gait; chimneys steam. Physics: the hull (barrel, bay, porch, railings, superstructure boxes) is one
 * kinematic body, each thigh / shin / foot its own kinematic body, and while docked each stair is a box on the
 * hull body.
 *
 * `object` must stay at the scene root with an identity transform: legs and steam are placed in its space as world
 * coordinates.
 */
export class Castle {
  readonly object = new THREE.Group();
  readonly door: Interactable;
  /** Called once when the front door finishes swinging open. */
  onEnter?: () => void;
  private readonly bp: Blueprint;
  private readonly model: CastleModel;
  private readonly steam: Steam;
  private readonly brain: CastleBrain;
  private readonly gait: Gait;
  private readonly doorToggle = new Toggle(INTERIOR.doorSwingTime, false);
  private doorTriggered = false;
  private enterSent = false;
  private out: Readonly<BrainOutput>;
  private readonly state: { routeS: number; docked: boolean };

  private readonly root: THREE.Group;
  private readonly pos = new THREE.Vector3();
  private yaw = 0;
  /** Hull bottom height without bob or breathing (the stairs are measured against it). */
  private levelY = 0;
  private prevCrouch: number;
  private readonly porchFrontZ: number;
  /**
   * Kneel-pause zone, hull-local x/z: per-part boxes around every below-deck part (barrel, sockets, brackets, bay,
   * porch, railings) grown by the player's capsule radius plus CASTLE.kneelSkin, front edges clipped at
   * porchFrontZ - capsuleRadius (so open sky beside the narrower porch never freezes kneeling, and the stair landing
   * is handled by the stair deferral instead).
   */
  private readonly footprint: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];

  private readonly legs: LegFrame[] = [];
  private readonly knees = [0, 1, 2, 3].map(() => new THREE.Vector3());
  private readonly chimneys: THREE.Vector3[];
  private readonly emitters: THREE.Vector3[];
  private flight: StairFlight | null = null;

  private readonly hullBody: RigidBody;
  private readonly legBodies: LegBodies[] = [];
  private stairColliders: Collider[] = [];

  constructor(private readonly physics: PhysicsWorld, private readonly groundAt: HeightFn,
    state: { routeS: number; docked: boolean } = castleState) {
    this.state = state;
    this.object.name = 'castle-assembly';
    this.bp = createBlueprint(CASTLE.seed);
    this.model = createCastleModel(this.bp);
    this.root = this.model.root;
    this.object.add(this.root);
    for (const l of this.model.legs) this.object.add(l.thigh, l.shin, l.foot);
    this.steam = createSteam(CASTLE.steamPuffs, CASTLE.seed);
    this.object.add(this.steam.object);

    const porch = this.bp.parts.find((p) => p.kind === 'porch');
    if (!porch) throw new Error('blueprint has no porch');
    this.porchFrontZ = porch.position[2] - porch.size[2] / 2;
    this.chimneys = this.bp.chimneyTops.map((t) => new THREE.Vector3(...t));
    this.emitters = this.chimneys.map(() => new THREE.Vector3());
    const barrel = this.bp.parts[BARREL_PART];
    if (barrel?.kind !== 'hull' || barrel.shape !== 'cylinder') throw new Error('blueprint barrel is not parts[BARREL_PART]');
    const grow = PLAYER.capsuleRadius + CASTLE.kneelSkin;
    const minFrontZ = this.porchFrontZ - PLAYER.capsuleRadius;
    for (const p of this.bp.parts) {
      if (p.position[1] - p.size[1] / 2 >= CASTLE.hullHeight) continue; // on the deck
      // Exact x/z extents of the box turned by rotationY.
      const c = Math.abs(Math.cos(p.rotationY)), sn = Math.abs(Math.sin(p.rotationY));
      const hx = (c * p.size[0] + sn * p.size[2]) / 2, hz = (sn * p.size[0] + c * p.size[2]) / 2;
      const minZ = Math.max(p.position[2] - hz - grow, minFrontZ);
      const maxZ = p.position[2] + hz + grow;
      if (minZ >= maxZ) continue;
      this.footprint.push({
        minX: p.position[0] - hx - grow,
        maxX: p.position[0] + hx + grow,
        minZ,
        maxZ,
      });
    }

    this.brain = new CastleBrain(state.docked);
    this.out = this.brain.output;
    this.prevCrouch = this.out.crouch;
    for (let i = 0; i < 4; i++) this.legs.push({ hip: new THREE.Vector3(), rest: new THREE.Vector3() });

    this.placeHull(0, 0);
    this.gait = new Gait(groundAt, this.legs);
    this.placeLegs();
    // Restored docked: the flight is measured now (there is no "crouch reaches 1" frame).
    if (this.out.crouch >= 1) this.measureStairs();
    if (this.flight) this.model.setStairs(this.flight.steps, this.flight.rise, this.out.stairs);

    this.hullBody = physics.addKinematicBody(this.root.position, this.root.quaternion);
    this.buildHullColliders();
    for (let i = 0; i < 4; i++) this.legBodies.push(this.buildLegBodies());
    this.syncLegBodies(true);
    this.syncStairColliders(null); // P1: a castle restored docked has its stairs at once
    this.updateEmitters();

    this.door = {
      object: this.model.doorLeaf,
      reach: 3.6,
      prompt: () => (this.out.mode === 'docked' && !this.doorTriggered ? '进入城堡' : null),
      interact: () => {
        if (this.out.mode !== 'docked' || this.doorTriggered) return;
        this.doorTriggered = true;
        this.doorToggle.toggle();
      },
    };
  }

  get mode(): CastleMode { return this.out.mode; }

  /** World position of the hull bottom centre (a copy owned by the castle; do not modify). */
  get position(): THREE.Vector3 { return this.pos; }

  /** The measured stair flight (null until the castle has knelt once). */
  get stairFlight(): (StairFlight & { bottomTread: THREE.Vector3 }) | null {
    const f = this.flight;
    if (!f) return null;
    const d = CASTLE.stairDepth;
    const bottomTread = new THREE.Vector3(0, this.bp.porchFloorY - (f.steps - 1) * f.rise, this.porchFrontZ - (f.steps - 0.5) * d)
      .applyMatrix4(this.root.matrix);
    return { steps: f.steps, rise: f.rise, bottomTread };
  }

  /** World position of the front door (centre of the door leaf). */
  get doorPosition(): THREE.Vector3 {
    return new THREE.Vector3(...this.bp.door).applyMatrix4(this.root.matrix);
  }

  /**
   * World position of foot i (0 LF, 1 RF, 2 LH, 3 RH), on the ground when planted. This is the gait's live
   * internal vector: it changes every update(); copy it to keep it, never modify it.
   */
  footPosition(i: number): THREE.Vector3 { return this.gait.feet[i]; }

  /** Draw calls of the castle (model with stairs and outlines, plus steam). */
  drawCalls(): number { return this.model.drawCalls() + 1; }

  /** Docked: the ground 1 m in front of the bottom step, facing the front door. Otherwise null. */
  exitSpawn(): SpawnPoint | null {
    const f = this.flight;
    if (this.out.mode !== 'docked' || !f) return null;
    const p = new THREE.Vector3(0, 0, this.porchFrontZ - f.steps * CASTLE.stairDepth - EXIT_GAP).applyMatrix4(this.root.matrix);
    p.y = this.groundAt(p.x, p.z);
    let yaw = this.yaw + Math.PI;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    return { position: p, yaw };
  }

  /** Docked: on the porch 1.2 m in front of the door, facing outward (yaw = castle yaw). Otherwise null. */
  porchSpawn(): SpawnPoint | null {
    if (this.out.mode !== 'docked' || !this.flight) return null;
    const lz = this.bp.door[2] - 1.2;
    const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    const p = new THREE.Vector3(
      this.pos.x + lz * sn,
      this.levelY + this.bp.porchFloorY + CASTLE.breathAmplitude,
      this.pos.z + lz * c,
    );
    return { position: p, yaw: this.yaw };
  }

  /**
   * One frame (order: brain, route, hull pose, legs, stairs, physics, steam).
   *
   * Kneel pause: while kneeling or rising, if the player stands under the hull (inside the below-deck footprint
   * grown by the capsule radius plus CASTLE.kneelSkin and clipped at the porch front, feet below the hull bottom), the brain gets dt = 0, so the crouch holds
   * (and no mode change happens) until the player steps out. Moving bodies do not push the player's character
   * controller, so the hull must not sink onto them.
   */
  update(dt: number, elapsed: number, player: THREE.Vector3): void {
    if (!(dt > 0)) return;
    // 1. Brain: horizontal player distance to the hull centre, and whether every foot is down.
    const playerDist = Math.hypot(player.x - this.pos.x, player.z - this.pos.z);
    const crouching = this.out.mode === 'kneeling' || this.out.mode === 'rising';
    const brainDt = crouching && this.playerUnderHull(player) ? 0 : dt;
    this.out = this.brain.update(brainDt, playerDist, this.gait.allPlanted);

    // 2. Route position (s and yaw stay coupled: the hull only turns while it moves).
    const distance = this.out.speed * dt;
    if (distance > 0) {
      const L = castleRoute.length;
      this.state.routeS = (((this.state.routeS + distance) % L) + L) % L;
    }
    this.state.docked = this.out.mode === 'docked';

    // 3. Hull pose; the gait bob uses the swing progress of the leg in the air (last frame's gait state).
    let swing = 0;
    for (let i = 0; i < 4; i++) swing = Math.max(swing, Math.sin(Math.PI * this.gait.swingProgress(i)));
    this.placeHull(elapsed, -CASTLE.bobAmplitude * swing);

    // 4. Legs.
    this.gait.update(dt, distance, this.legs);
    this.placeLegs();

    // 5. Stairs: measured once on the frame the crouch reaches 1, then only the unfold changes.
    // L3: when the castle settles down to greet you, let out a gentle "yawn" puff of steam rings!
    const crouch = this.out.crouch;
    if (crouch >= 1 && this.prevCrouch < 1) {
      this.measureStairs();
      this.updateEmitters();
      this.steam.burst?.(this.emitters, WIND, 3);
    }
    this.prevCrouch = crouch;
    if (this.flight) this.model.setStairs(this.flight.steps, this.flight.rise, this.out.stairs);

    // 6. Physics (applied on the next world step).
    this.hullBody.setNextKinematicTranslation(this.root.position);
    this.hullBody.setNextKinematicRotation(this.root.quaternion);
    this.syncLegBodies(false);
    this.syncStairColliders(player);

    // 7. Front door swing (only while docked; walking resets it closed).
    if (this.out.mode !== 'docked') {
      if (this.doorToggle.open) this.doorToggle.toggle();
      this.doorTriggered = false;
      this.enterSent = false;
      this.model.doorLeaf.rotation.y = 0;
    } else {
      this.doorToggle.update(dt);
      this.model.doorLeaf.rotation.y = this.doorToggle.t * (Math.PI * 0.5);
      if (this.doorTriggered && !this.enterSent && !this.doorToggle.moving && this.doorToggle.open) {
        this.enterSent = true;
        this.onEnter?.();
      }
    }

    // 8. Steam from the chimney tops.
    this.updateEmitters();
    this.steam.update(dt, this.emitters, WIND);
  }

  private disposed = false;

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // Removing a body removes its colliders (the stair boxes ride on the hull body).
    this.physics.removeBody(this.hullBody);
    for (const b of this.legBodies) {
      this.physics.removeBody(b.thigh);
      this.physics.removeBody(b.shin);
      this.physics.removeBody(b.foot);
    }
    this.stairColliders = [];
    this.model.dispose();
    this.steam.object.removeFromParent();
    this.steam.dispose();
    this.object.removeFromParent();
  }

  /** Hull pose from the route, the ground under the four rest footholds, crouch, bob and breathing. */
  private placeHull(elapsed: number, bob: number): void {
    const crouch = this.out.crouch;
    const s = this.state.routeS;
    castleRoute.pointAt(s, _p);
    const yaw = castleRoute.yawAt(s);
    this.yaw = yaw;
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      // Rest footholds use the yaw only (not the tilt), so the hull height does not feed back into itself.
      const lx = LEG_SX[i] * CASTLE.restFootX, lz = LEG_SZ[i] * CASTLE.restFootZ;
      const x = _p.x + lx * c + lz * sn, z = _p.z - lx * sn + lz * c;
      const h = this.groundAt(x, z);
      _ground[i] = h;
      sum += h;
      this.legs[i].rest.set(x, h, z);
    }
    const front = (_ground[0] + _ground[1]) / 2, back = (_ground[2] + _ground[3]) / 2;
    const left = (_ground[0] + _ground[2]) / 2, right = (_ground[1] + _ground[3]) / 2;
    const level = 1 - crouch;
    // Positive pitch raises the bow (-Z); positive roll raises the right (+X) side.
    const pitch = THREE.MathUtils.clamp(Math.atan2(front - back, 2 * CASTLE.restFootZ), -TILT_MAX, TILT_MAX) * level;
    const roll = THREE.MathUtils.clamp(Math.atan2(right - left, 2 * CASTLE.restFootX), -TILT_MAX, TILT_MAX) * level;
    this.levelY = sum / 4 + THREE.MathUtils.lerp(CASTLE.hullBottomWalk, CASTLE.hullBottomDocked, crouch);
    const breath = CASTLE.breathAmplitude * Math.sin((2 * Math.PI * elapsed) / CASTLE.breathPeriod);
    this.root.position.set(_p.x, this.levelY + level * bob + crouch * breath, _p.z);
    this.root.rotation.set(pitch, yaw, roll, 'YXZ');
    this.root.updateMatrix();
    this.pos.copy(this.root.position);
    for (let i = 0; i < 4; i++) {
      this.legs[i].hip.set(LEG_SX[i] * CASTLE.hipX, 0, LEG_SZ[i] * CASTLE.hipZ).applyMatrix4(this.root.matrix);
    }
  }

  private placeLegs(): void {
    for (let i = 0; i < 4; i++) {
      _hint.set(LEG_SX[i], CASTLE.kneeBendUp, 0).applyQuaternion(this.root.quaternion);
      const hip = this.legs[i].hip, foot = this.gait.feet[i];
      solveTwoBone(hip, foot, CASTLE.thighLength, CASTLE.shinLength, _hint, this.knees[i]);
      this.model.setLeg(i, hip, this.knees[i], foot);
    }
  }

  /**
   * Drop from the porch front edge to the ground under the bottom tread (iterated, since the tread's position
   * depends on the step count): steps = ceil(drop / stairRiseMax), rise = drop / steps. The hull is level here.
   */
  private measureStairs(): void {
    const d = CASTLE.stairDepth, max = CASTLE.stairRiseMax;
    const top = this.levelY + this.bp.porchFloorY;
    const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    const groundAhead = (lz: number) => this.groundAt(this.pos.x + lz * sn, this.pos.z + lz * c);
    let drop = top - groundAhead(this.porchFrontZ);
    for (let k = 0; k < 4; k++) {
      const steps = Math.max(1, Math.ceil(Math.max(drop, 1e-3) / max));
      const next = top - groundAhead(this.porchFrontZ - (steps - 0.5) * d);
      if (Math.abs(next - drop) < 1e-9) break;
      drop = next;
    }
    drop = Math.max(drop, max * 0.25); // ground at or above the porch: one shallow step
    const steps = Math.max(1, Math.ceil(drop / max));
    this.flight = { steps, rise: drop / steps };
  }

  private buildHullColliders(): void {
    const body = this.hullBody, ph = this.physics;
    const rot = { x: 0, y: 0, z: 0, w: 1 };
    for (const p of this.bp.parts) {
      const [px, py, pz] = p.position;
      const [sx, sy, sz] = p.size;
      if (p.kind === 'hull' && p.shape === 'cylinder') {
        if (p === this.bp.parts[BARREL_PART]) {
          const pts = hullPoints(sx, sy, sz);
          for (let k = 0; k < pts.length; k += 3) { pts[k] += px; pts[k + 1] += py - sy / 2; pts[k + 2] += pz; }
          ph.addConvexHullTo(body, pts);
        } else {
          ph.addCylinderTo(body, sy / 2, Math.max(sx, sz) / 2, { x: px, y: py, z: pz });
        }
        continue;
      }
      const solid = p.kind === 'hull' || p.kind === 'porch' || p.kind === 'door' || p.kind === 'house' || p.kind === 'tower'
        || (p.kind === 'railing' && py < CASTLE.hullHeight);
      if (!solid || (p.shape !== 'box' && p.shape !== 'cylinder')) continue;
      rot.y = Math.sin(p.rotationY / 2);
      rot.w = Math.cos(p.rotationY / 2);
      ph.addBoxTo(body, { x: px, y: py, z: pz }, { x: sx / 2, y: sy / 2, z: sz / 2 }, rot);
    }
  }

  private buildLegBodies(): LegBodies {
    const ph = this.physics;
    const thigh = ph.addKinematicBody();
    const thighCol = ph.addCapsuleTo(thigh, CASTLE.thighLength / 2, CASTLE.thighRadiusTop);
    const shin = ph.addKinematicBody();
    const shinCol = ph.addCapsuleTo(shin, CASTLE.shinLength / 2, CASTLE.shinRadiusTop);
    const foot = ph.addKinematicBody();
    ph.addCylinderTo(foot, FOOT_COLLIDER.halfHeight, FOOT_COLLIDER.radius, { x: 0, y: FOOT_COLLIDER.halfHeight, z: 0 });
    return { thigh, shin, foot, thighCol, shinCol };
  }

  /** immediate: teleport (construction); otherwise set the next kinematic pose for the coming step. */
  private syncLegBodies(immediate: boolean): void {
    for (let i = 0; i < 4; i++) {
      const b = this.legBodies[i];
      const hip = this.legs[i].hip, knee = this.knees[i], foot = this.gait.feet[i];
      placeBoneBody(b.thigh, b.thighCol, hip, knee, immediate);
      placeBoneBody(b.shin, b.shinCol, knee, foot, immediate);
      if (immediate) b.foot.setTranslation(foot, true);
      else b.foot.setNextKinematicTranslation(foot);
    }
  }

  /** Player position in hull-local x/z (yaw only: the hull is level while docked or nearly so). */
  private toLocal(p: THREE.Vector3): { x: number; z: number } {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    _local.x = dx * c - dz * sn;
    _local.z = dx * sn + dz * c;
    return _local;
  }

  private playerUnderHull(player: THREE.Vector3): boolean {
    if (player.y >= this.pos.y - 0.1) return false; // on the porch or above
    const l = this.toLocal(player);
    for (let i = 0; i < this.footprint.length; i++) {
      const fp = this.footprint[i];
      if (l.x > fp.minX && l.x < fp.maxX && l.z > fp.minZ && l.z < fp.maxZ) return true;
    }
    return false;
  }

  /** True while the player's capsule overlaps the stair flight's footprint below porch height. */
  private playerOnStairSpot(player: THREE.Vector3, steps: number): boolean {
    if (player.y >= this.levelY + this.bp.porchFloorY - 0.05) return false; // on the porch: clear of the flight
    const r = PLAYER.capsuleRadius;
    const l = this.toLocal(player);
    return Math.abs(l.x) < CASTLE.stairWidth / 2 + r
      && l.z > this.porchFrontZ - steps * CASTLE.stairDepth - r && l.z < this.porchFrontZ + r;
  }

  /**
   * Stair boxes exist only while docked: one per tread, from its top down below the foot of the flight. They are
   * not created while the player stands in the flight's footprint (the character controller cannot get out of a
   * box that appears around it); creation retries every frame until the player steps clear. player = null skips
   * the check (construction).
   */
  private syncStairColliders(player: THREE.Vector3 | null): void {
    const want = this.out.mode === 'docked' && this.flight !== null;
    if (want && this.stairColliders.length === 0) {
      const { steps, rise } = this.flight!;
      if (player && this.playerOnStairSpot(player, steps)) return;
      const d = CASTLE.stairDepth;
      const bottom = this.bp.porchFloorY - steps * rise - STAIR_SKIRT;
      for (let k = 1; k <= steps; k++) {
        const top = this.bp.porchFloorY - (k - 1) * rise;
        this.stairColliders.push(this.physics.addBoxTo(this.hullBody,
          { x: 0, y: (top + bottom) / 2, z: this.porchFrontZ - (k - 0.5) * d },
          { x: CASTLE.stairWidth / 2, y: (top - bottom) / 2, z: d / 2 }));
      }
    } else if (!want && this.stairColliders.length > 0) {
      for (const c of this.stairColliders) this.physics.removeCollider(c);
      this.stairColliders = [];
    }
  }

  private updateEmitters(): void {
    for (let k = 0; k < this.chimneys.length; k++) this.emitters[k].copy(this.chimneys[k]).applyMatrix4(this.root.matrix);
  }
}

/** Capsule body along the bone a -> b (capsule axis = body local Y), resized when the bone stretches. */
function placeBoneBody(body: RigidBody, col: Collider, a: THREE.Vector3, b: THREE.Vector3, immediate: boolean): void {
  _v.subVectors(b, a);
  const len = _v.length();
  if (len < 1e-6) return;
  _q.setFromUnitVectors(_up, _v.multiplyScalar(1 / len));
  _p.addVectors(a, b).multiplyScalar(0.5);
  if (Math.abs(col.halfHeight() - len / 2) > 0.01) col.setHalfHeight(len / 2);
  if (immediate) {
    body.setTranslation(_p, true);
    body.setRotation(_q, true);
  } else {
    body.setNextKinematicTranslation(_p);
    body.setNextKinematicRotation(_q);
  }
}

/** Points of the bellied superellipse barrel (model.ts barrelGeometry), y from 0 to height, centred in x/z. */
function hullPoints(width: number, height: number, length: number): Float32Array {
  const out = new Float32Array(HULL_RINGS.length * HULL_RING_POINTS * 3);
  const e = 2 / HULL_EXP;
  let o = 0;
  for (const t of HULL_RINGS) {
    const f = hullProfile(t);
    for (let k = 0; k < HULL_RING_POINTS; k++) {
      const phi = (k / HULL_RING_POINTS) * Math.PI * 2;
      const c = Math.cos(phi), s = Math.sin(phi);
      out[o++] = (width / 2) * f * Math.sign(c) * Math.abs(c) ** e;
      out[o++] = t * height;
      out[o++] = (length / 2) * f * Math.sign(s) * Math.abs(s) ** e;
    }
  }
  return out;
}
