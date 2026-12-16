import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PLAYER } from '../config';
import type { SpawnPoint } from '../core/GameScene';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { applyLook, desiredHorizontalVelocity, integrateVertical, type MoveInput } from './movement';

/** Distance from the capsule centre to the feet. */
const CENTER_OFFSET = PLAYER.capsuleHalfHeight + PLAYER.capsuleRadius;

export class PlayerController {
  private yawRad = 0;
  private pitchRad = 0;
  private vy = 0;
  private grounded = false;
  private readonly foot = new THREE.Vector3();
  private spawn: SpawnPoint = { position: new THREE.Vector3(), yaw: 0 };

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

  attach(physics: PhysicsWorld, spawn: SpawnPoint): void {
    this.mountPhysics(physics);
    this.spawn = { position: spawn.position.clone(), yaw: spawn.yaw };
    this.respawn();
    this.pitchRad = 0;
    this.syncCamera();
  }

  /** Moves to another physics world at `at`, keeping pitch and vertical speed; `respawn` becomes the fall-reset point. */
  transfer(physics: PhysicsWorld, at: SpawnPoint, respawn: SpawnPoint): void {
    this.mountPhysics(physics);
    this.spawn = { position: respawn.position.clone(), yaw: respawn.yaw };
    this.foot.copy(at.position);
    this.yawRad = at.yaw;
    const c = { x: at.position.x, y: at.position.y + CENTER_OFFSET, z: at.position.z };
    this.body?.setTranslation(c, true);
    this.body?.setNextKinematicTranslation(c);
    this.syncCamera();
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
  update(dt: number, input: MoveInput, look: { dx: number; dy: number }, enabled: boolean): void {
    const { body, collider, controller } = this;
    if (!body || !collider || !controller) return;

    let hx = 0;
    let hz = 0;
    if (enabled) {
      const l = applyLook(this.yawRad, this.pitchRad, look.dx, look.dy);
      this.yawRad = l.yaw;
      this.pitchRad = l.pitch;
      const v = desiredHorizontalVelocity(input, this.yawRad);
      hx = v.x;
      hz = v.z;
    }
    this.vy = integrateVertical(this.vy, this.grounded, enabled && input.jump, dt);

    const wantY = this.vy * dt;
    controller.computeColliderMovement(collider, { x: hx * dt, y: wantY, z: hz * dt });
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

  /** Moves the feet to `position` facing `yaw` (default: unchanged), keeping the respawn point. Needs attach(). */
  teleport(position: THREE.Vector3, yaw = this.yawRad): void {
    if (!this.body) return;
    this.placeAt(position, yaw);
    this.syncCamera();
  }

  private respawn(): void {
    this.placeAt(this.spawn.position, this.spawn.yaw);
  }

  private placeAt(p: THREE.Vector3, yaw: number): void {
    this.foot.copy(p);
    this.yawRad = yaw;
    this.vy = 0;
    this.grounded = false;
    const c = { x: p.x, y: p.y + CENTER_OFFSET, z: p.z };
    this.body?.setTranslation(c, true);
    this.body?.setNextKinematicTranslation(c);
  }

  private syncCamera(): void {
    this.camera.position.set(this.foot.x, this.foot.y + PLAYER.eyeHeight, this.foot.z);
    this.camera.rotation.set(this.pitchRad, this.yawRad, 0, 'YXZ');
  }
}
