import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PLAYER } from '../config';
import type { SpawnPoint } from '../core/GameScene';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import {
  applyLook,
  approachVelocity,
  desiredHorizontalVelocity,
  integrateVertical,
  smoothAngle,
  type MoveInput,
} from './movement';
import { DEFAULT_SEAT_EYE_OFFSET, type SeatSpec } from './Seat';

/** Distance from the capsule centre to the feet. */
const CENTER_OFFSET = PLAYER.capsuleHalfHeight + PLAYER.capsuleRadius;
const SIT_TRANSITION_TIME = 0.65;
const STAND_TRANSITION_TIME = 0.5;
const SEATED_YAW_LIMIT = (110 * Math.PI) / 180;
const SEATED_PITCH_MIN = (-45 * Math.PI) / 180;
const SEATED_PITCH_MAX = (75 * Math.PI) / 180;
/** Seconds of quiet sitting before HUD fades completely away (W4). */
export const QUIET_SIT_SECONDS = 60;

export interface SitEvent {
  sitting: boolean;
  seatId: string | null;
}

function smoothstep01(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/** Shortest signed angle delta from `a` to `b` in [-PI, PI]. */
function shortestAngleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class PlayerController {
  private yawRad = 0;
  private pitchRad = 0;
  private camYaw = 0;
  private camPitch = 0;
  private vx = 0;
  private vz = 0;
  private vy = 0;
  private grounded = false;
  private readonly foot = new THREE.Vector3();
  private spawn: SpawnPoint = { position: new THREE.Vector3(), yaw: 0 };

  // W4 sitting state
  private seat: SeatSpec | null = null;
  private sitPhase: 'standing' | 'sitting-down' | 'seated' | 'standing-up' = 'standing';
  private transitionT = 1;
  private readonly fromEye = new THREE.Vector3();
  private readonly toEye = new THREE.Vector3();
  private fromYaw = 0;
  private fromPitch = 0;
  private _sitDuration = 0;
  private quietFired = false;

  /** Optional hooks for future sound / music / ritual listeners. */
  onSitChange?: (e: SitEvent) => void;
  onQuietMinute?: (seatId: string) => void;

  private physics: PhysicsWorld | null = null;
  private body: RAPIER.RigidBody | null = null;
  private collider: RAPIER.Collider | null = null;
  private controller: RAPIER.KinematicCharacterController | null = null;

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    camera.rotation.order = 'YXZ';
  }

  get position(): THREE.Vector3 { return this.foot; }
  /** True while standing on something (from the last update). */
  get onGround(): boolean { return this.grounded; }
  get yaw(): number { return this.yawRad; }
  get pitch(): number { return this.pitchRad; }
  get sitting(): boolean { return this.sitPhase === 'sitting-down' || this.sitPhase === 'seated'; }
  get sitDuration(): number { return this._sitDuration; }
  get quietSitting(): boolean { return this.sitting && this._sitDuration >= QUIET_SIT_SECONDS; }
  get currentSeatId(): string | null { return this.seat?.id ?? null; }
  /** Current horizontal speed (m/s), useful for subtle audio/visual hooks. */
  get horizontalSpeed(): number { return Math.hypot(this.vx, this.vz); }

  attach(physics: PhysicsWorld, spawn: SpawnPoint): void {
    this.clearSit(false);
    this.mountPhysics(physics);
    this.spawn = { position: spawn.position.clone(), yaw: spawn.yaw };
    this.respawn();
    this.pitchRad = 0;
    this.camPitch = 0;
    this.syncCamera();
  }

  /** Moves to another physics world at `at`, keeping pitch and vertical speed; `respawn` becomes the fall-reset point. */
  transfer(physics: PhysicsWorld, at: SpawnPoint, respawn: SpawnPoint): void {
    this.clearSit(false);
    this.mountPhysics(physics);
    this.spawn = { position: respawn.position.clone(), yaw: respawn.yaw };
    this.foot.copy(at.position);
    this.yawRad = at.yaw;
    this.camYaw = at.yaw;
    this.camPitch = this.pitchRad;
    this.vx = 0;
    this.vz = 0;
    const c = { x: at.position.x, y: at.position.y + CENTER_OFFSET, z: at.position.z };
    this.body?.setTranslation(c, true);
    this.body?.setNextKinematicTranslation(c);
    this.syncCamera();
  }

  /** Sets camera yaw & pitch cleanly without smoothing lag (e.g. when handing off from IntroCamera). */
  setAngles(yaw: number, pitch: number): void {
    this.yawRad = yaw;
    this.camYaw = yaw;
    this.pitchRad = pitch;
    this.camPitch = pitch;
    this.syncCamera();
  }

  /** Gently lowers the player onto `seat` (W4). Moving or pressing jump stands back up. */
  sit(seat: SeatSpec): void {
    if (this.sitting) return;
    this.seat = seat;
    this.sitPhase = 'sitting-down';
    this.transitionT = 0;
    this._sitDuration = 0;
    this.quietFired = false;
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;

    this.fromEye.copy(this.camera.position);
    const eyeOff = seat.eyeOffset ?? DEFAULT_SEAT_EYE_OFFSET;
    this.toEye.set(seat.position.x, seat.position.y + eyeOff, seat.position.z);
    this.fromYaw = this.camYaw;
    this.fromPitch = this.camPitch;
    this.yawRad = this.camYaw + shortestAngleDelta(this.camYaw, seat.yaw);
    this.pitchRad = seat.pitch ?? 0;

    this.onSitChange?.({ sitting: true, seatId: seat.id });
  }

  /** Gently stands back up to the seat's standPosition (W4). */
  standUp(): void {
    if (!this.sitting || !this.seat) return;
    const stand = this.seat.standPosition;
    this.sitPhase = 'standing-up';
    this.transitionT = 0;
    this._sitDuration = 0;
    this.quietFired = false;

    this.fromEye.copy(this.camera.position);
    this.toEye.set(stand.x, stand.y + PLAYER.eyeHeight, stand.z);
    this.placeAt(stand, this.yawRad);
    this.camPitch = this.pitchRad;

    this.onSitChange?.({ sitting: false, seatId: null });
  }

  private clearSit(notify: boolean): void {
    const was = this.sitting;
    this.seat = null;
    this.sitPhase = 'standing';
    this.transitionT = 1;
    this._sitDuration = 0;
    this.quietFired = false;
    if (was && notify) this.onSitChange?.({ sitting: false, seatId: null });
  }

  private mountPhysics(physics: PhysicsWorld): void {
    this.detach();
    this.physics = physics;
    const world = physics.world;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(PLAYER.capsuleHalfHeight, PLAYER.capsuleRadius), this.body);
    // Ground probes (castRayDown) must see the castle's kinematic bodies but never the player's own capsule.
    physics.excludeFromRays(this.collider);
    const c = world.createCharacterController(0.01);
    c.enableAutostep(PLAYER.stepHeight, 0.2, true);
    c.setMaxSlopeClimbAngle((PLAYER.maxSlopeDeg * Math.PI) / 180);
    c.enableSnapToGround(0.3);
    this.controller = c;
  }

  detach(): void {
    // A disposed world has already freed its bodies and controllers.
    if (this.physics && !this.physics.disposed) {
      if (this.collider && this.physics.rayExcluded === this.collider) this.physics.excludeFromRays(null);
      if (this.controller) this.physics.world.removeCharacterController(this.controller);
      if (this.body) this.physics.world.removeRigidBody(this.body);
    }
    this.physics = null;
    this.body = null;
    this.collider = null;
    this.controller = null;
  }

  /** Does not step the physics world; the main loop does that after this call. */
  update(dt: number, input: MoveInput, look: { dx: number; dy: number }, enabled: boolean, speedScale = 1): void {
    const { body, collider, controller } = this;
    if (!body || !collider || !controller) return;

    // Handle seated and transition states (W4)
    if (this.sitPhase !== 'standing') {
      this.updateSeated(dt, input, look, enabled);
      return;
    }

    let desiredX = 0;
    let desiredZ = 0;
    if (enabled) {
      const l = applyLook(this.yawRad, this.pitchRad, look.dx, look.dy);
      this.yawRad = l.yaw;
      this.pitchRad = l.pitch;
      this.camYaw = smoothAngle(this.camYaw, this.yawRad, dt, PLAYER.lookSmooth);
      this.camPitch = smoothAngle(this.camPitch, this.pitchRad, dt, PLAYER.lookSmooth);
      const v = desiredHorizontalVelocity(input, this.yawRad);
      desiredX = v.x * speedScale;
      desiredZ = v.z * speedScale;
    }

    if (enabled) {
      const next = approachVelocity({ x: this.vx, z: this.vz }, { x: desiredX, z: desiredZ }, dt);
      this.vx = next.x;
      this.vz = next.z;
    } else {
      this.vx = 0;
      this.vz = 0;
    }

    this.vy = integrateVertical(this.vy, this.grounded, enabled && input.jump, dt);

    const wantY = this.vy * dt;
    controller.computeColliderMovement(collider, { x: this.vx * dt, y: wantY, z: this.vz * dt });
    const m = controller.computedMovement();
    this.grounded = controller.computedGrounded();
    if (this.vy > 0 && m.y < wantY - 1e-4) this.vy = 0; // bumped a ceiling

    this.foot.x += m.x;
    this.foot.y += m.y;
    this.foot.z += m.z;
    body.setNextKinematicTranslation({ x: this.foot.x, y: this.foot.y + CENTER_OFFSET, z: this.foot.z });

    if (this.foot.y < PLAYER.fallResetY) this.respawn();
    this.syncCamera();
  }

  private updateSeated(dt: number, input: MoveInput, look: { dx: number; dy: number }, enabled: boolean): void {
    const movePressed = enabled && (input.forward !== 0 || input.right !== 0 || input.jump);

    if (this.sitPhase === 'sitting-down' && this.seat) {
      if (movePressed && this.transitionT > 0.25) {
        this.standUp();
        return;
      }
      this.transitionT = Math.min(1, this.transitionT + dt / SIT_TRANSITION_TIME);
      const u = smoothstep01(this.transitionT);
      this.camera.position.lerpVectors(this.fromEye, this.toEye, u);
      this.camYaw = this.fromYaw + (this.yawRad - this.fromYaw) * u;
      this.camPitch = this.fromPitch + (this.pitchRad - this.fromPitch) * u;
      this.camera.rotation.set(this.camPitch, this.camYaw, 0, 'YXZ');
      if (this.transitionT >= 1) {
        this.sitPhase = 'seated';
      }
      return;
    }

    if (this.sitPhase === 'seated' && this.seat) {
      if (movePressed) {
        this.standUp();
        return;
      }
      // Only time actually spent looking at the view counts (the pause veil or a paper card does not).
      if (enabled) this._sitDuration += dt;
      if (!this.quietFired && this._sitDuration >= QUIET_SIT_SECONDS) {
        this.quietFired = true;
        this.onQuietMinute?.(this.seat.id);
      }
      if (enabled) {
        const l = applyLook(this.yawRad, this.pitchRad, look.dx, look.dy);
        const centerYaw = this.seat.yaw;
        const delta = shortestAngleDelta(centerYaw, l.yaw);
        const clampedDelta = Math.max(-SEATED_YAW_LIMIT, Math.min(SEATED_YAW_LIMIT, delta));
        this.yawRad = this.camYaw + shortestAngleDelta(this.camYaw, centerYaw + clampedDelta);
        this.pitchRad = Math.max(SEATED_PITCH_MIN, Math.min(SEATED_PITCH_MAX, l.pitch));
        this.camYaw = smoothAngle(this.camYaw, this.yawRad, dt, PLAYER.lookSmooth);
        this.camPitch = smoothAngle(this.camPitch, this.pitchRad, dt, PLAYER.lookSmooth);
      }
      this.camera.position.copy(this.toEye);
      this.camera.rotation.set(this.camPitch, this.camYaw, 0, 'YXZ');
      return;
    }

    if (this.sitPhase === 'standing-up') {
      if (enabled) {
        const l = applyLook(this.yawRad, this.pitchRad, look.dx, look.dy);
        this.yawRad = l.yaw;
        this.pitchRad = l.pitch;
        this.camYaw = smoothAngle(this.camYaw, this.yawRad, dt, PLAYER.lookSmooth);
        this.camPitch = smoothAngle(this.camPitch, this.pitchRad, dt, PLAYER.lookSmooth);
      }
      this.transitionT = Math.min(1, this.transitionT + dt / STAND_TRANSITION_TIME);
      const u = smoothstep01(this.transitionT);
      this.camera.position.lerpVectors(this.fromEye, this.toEye, u);
      this.camera.rotation.set(this.camPitch, this.camYaw, 0, 'YXZ');
      if (this.transitionT >= 1) {
        this.seat = null;
        this.sitPhase = 'standing';
        this.syncCamera();
      }
    }
  }

  /** Moves the feet to `position` facing `yaw` (default: unchanged), keeping the respawn point. Needs attach(). */
  teleport(position: THREE.Vector3, yaw = this.yawRad): void {
    if (!this.body) return;
    this.clearSit(true);
    this.placeAt(position, yaw);
    this.syncCamera();
  }

  private respawn(): void {
    this.clearSit(true);
    this.placeAt(this.spawn.position, this.spawn.yaw);
  }

  private placeAt(p: THREE.Vector3, yaw: number): void {
    this.foot.copy(p);
    this.yawRad = yaw;
    this.camYaw = yaw;
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;
    this.grounded = false;
    const c = { x: p.x, y: p.y + CENTER_OFFSET, z: p.z };
    this.body?.setTranslation(c, true);
    this.body?.setNextKinematicTranslation(c);
  }

  private syncCamera(): void {
    this.camera.position.set(this.foot.x, this.foot.y + PLAYER.eyeHeight, this.foot.z);
    this.camera.rotation.set(this.camPitch, this.camYaw, 0, 'YXZ');
  }
}
