import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

let initPromise: Promise<void> | null = null;

/** Runs RAPIER.init() once for the whole app; repeated calls return the same promise. */
export function initPhysics(): Promise<void> {
  initPromise ??= RAPIER.init();
  return initPromise;
}

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _quat = new THREE.Quaternion();

/**
 * Invisible guards: colliders that are only there to keep a running, jumping player in (the 3 m walls over a low
 * railing, a shoreline fence, a wall top, a cliff railing). Create them with addBox(..., { guard: true }) (a layout
 * marks its Box with `guard: true`). They block the player like any other collider, but the interaction occlusion
 * ray (castRay with { throughGuards: true }) passes through them, so an interactable behind one can still be aimed
 * at. Rapier collision groups: membership in the high 16 bits, filter in the low 16; guards are members of
 * GROUP_GUARD only and still collide with everything.
 */
const GROUP_GUARD = 0x0002;
const GUARD_GROUPS = (GROUP_GUARD << 16) | 0xffff;
/** A ray that is a member of group 1 and tests against every group except GROUP_GUARD. */
const RAY_THROUGH_GUARDS = (0x0001 << 16) | (0xffff & ~GROUP_GUARD);

export class PhysicsWorld {
  readonly world: RAPIER.World;
  private _disposed = false;
  private dirty = false;
  private rayExclude: RAPIER.Collider | null = null;

  constructor() {
    // Everything dynamic is driven by hand (kinematic character), so no gravity here.
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  }

  get disposed(): boolean { return this._disposed; }

  /**
   * Adds a static heightfield centred on the origin in x/z, spanning `size` metres on both axes.
   *
   * Heightfield layout: `heights` holds `samples * samples` values and the sample at
   * grid column `i` (x direction) and grid row `j` (z direction) lives at index
   * `k = i * samples + j` (i.e. the z index varies fastest; Rapier stores column-major).
   * Its world position is
   *   x = -size / 2 + i * size / (samples - 1)
   *   z = -size / 2 + j * size / (samples - 1)
   * and its height is `heights[k]` metres (y up). Equivalently, for k:
   *   i = floor(k / samples), j = k % samples.
   */
  addHeightfield(heights: Float32Array, samples: number, size: number): void {
    const cells = samples - 1;
    const desc = RAPIER.ColliderDesc.heightfield(cells, cells, heights, { x: size, y: 1, z: size });
    this.addCollider(desc);
  }

  /**
   * Adds a static box, optionally yawed about Y and (applied first) tilted about X. `guard: true` makes it an
   * invisible guard: it blocks the player but never occludes interaction (see GROUP_GUARD).
   */
  addBox(center: THREE.Vector3Like, halfExtents: THREE.Vector3Like, rotationY = 0, tiltX = 0,
    opts: { guard?: boolean } = {}): void {
    _euler.set(tiltX, rotationY, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    const desc = RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setTranslation(center.x, center.y, center.z)
      .setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w });
    if (opts.guard) desc.setCollisionGroups(GUARD_GROUPS);
    this.addCollider(desc);
  }

  addCylinder(center: THREE.Vector3Like, radius: number, halfHeight: number): void {
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius).setTranslation(center.x, center.y, center.z);
    this.addCollider(desc);
  }

  /**
   * Ring of thin boxes whose inner faces lie on (or just inside) `radius`; spans y in [-height, height].
   * `guard: true` makes every box an invisible guard (blocks the player, never occludes interaction).
   */
  addBoundaryWall(radius: number, height: number, segments = 64, opts: { guard?: boolean } = {}): void {
    const thickness = 1;
    const half = Math.PI / segments;
    const centerR = radius * Math.cos(half) + thickness / 2;
    const halfLen = centerR * Math.tan(half) + 0.05;
    for (let s = 0; s < segments; s++) {
      const theta = (s / segments) * Math.PI * 2;
      this.addBox(
        { x: Math.cos(theta) * centerR, y: 0, z: Math.sin(theta) * centerR },
        { x: thickness / 2, y: height, z: halfLen },
        -theta,
        0,
        opts,
      );
    }
  }

  private syncBroadPhase(): void {
    // Rapier's broad phase (used by ray casts) only learns about new colliders on step().
    // Refresh it with a zero-length step so no body advances.
    if (!this.dirty) return;
    const dt = this.world.timestep;
    this.world.timestep = 0;
    this.world.step();
    this.world.timestep = dt;
    this.dirty = false;
  }

  /**
   * Returns the y of the first surface hit by a downward ray, or null.
   * Static geometry and kinematic bodies (the walking castle) are hit; only the collider registered with
   * excludeFromRays (the player capsule) is skipped.
   * Never moves bodies: a pending kinematic translation stays pending.
   */
  castRayDown(x: number, z: number, fromY = 1000): number | null {
    this.syncBroadPhase();
    const ray = new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, fromY + 1000, true, undefined, undefined, this.rayExclude ?? undefined);
    return hit ? fromY - hit.timeOfImpact : null;
  }

  /**
   * Casts a ray from `origin` along `dir` up to `maxDist` metres, excluding the player collider. Returns hit distance
   * or null. `throughGuards` ignores invisible guards (the interaction occlusion ray).
   */
  castRay(origin: THREE.Vector3Like, dir: THREE.Vector3Like, maxDist: number,
    opts: { throughGuards?: boolean } = {}): number | null {
    const len = Math.hypot(dir.x, dir.y, dir.z);
    if (len < 1e-8 || maxDist <= 0) return null;
    this.syncBroadPhase();
    const ray = new RAPIER.Ray(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: dir.x / len, y: dir.y / len, z: dir.z / len },
    );
    const groups = opts.throughGuards ? RAY_THROUGH_GUARDS : undefined;
    const hit = this.world.castRay(ray, maxDist, true, undefined, groups, this.rayExclude ?? undefined);
    return hit ? hit.timeOfImpact : null;
  }

  /** The collider castRayDown skips (PlayerController registers its capsule); null clears it. */
  excludeFromRays(collider: RAPIER.Collider | null): void {
    this.rayExclude = collider;
  }

  /** Collider currently skipped by castRayDown. */
  get rayExcluded(): RAPIER.Collider | null { return this.rayExclude; }

  /** Creates a position-based kinematic body at `translation` (and `rotation`), placed at once (no sweep). */
  addKinematicBody(translation: THREE.Vector3Like = { x: 0, y: 0, z: 0 },
    rotation: { x: number; y: number; z: number; w: number } = { x: 0, y: 0, z: 0, w: 1 }): RAPIER.RigidBody {
    const desc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(translation.x, translation.y, translation.z)
      .setRotation(rotation);
    return this.world.createRigidBody(desc);
  }

  /** Box on `body`, centred at body-local `center`, optionally rotated (body-local quaternion). */
  addBoxTo(body: RAPIER.RigidBody, center: THREE.Vector3Like, halfExtents: THREE.Vector3Like,
    rotation: { x: number; y: number; z: number; w: number } = { x: 0, y: 0, z: 0, w: 1 }): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setTranslation(center.x, center.y, center.z)
      .setRotation(rotation);
    return this.addCollider(desc, body);
  }

  /** Capsule along the body's local Y axis (half height of the straight part plus radius caps). */
  addCapsuleTo(body: RAPIER.RigidBody, halfHeight: number, radius: number,
    center: THREE.Vector3Like = { x: 0, y: 0, z: 0 }): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.capsule(halfHeight, radius).setTranslation(center.x, center.y, center.z);
    return this.addCollider(desc, body);
  }

  /** Upright cylinder on `body` (body-local Y axis). */
  addCylinderTo(body: RAPIER.RigidBody, halfHeight: number, radius: number,
    center: THREE.Vector3Like = { x: 0, y: 0, z: 0 }): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius).setTranslation(center.x, center.y, center.z);
    return this.addCollider(desc, body);
  }

  /** Convex hull of `points` (x, y, z triples, body-local) on `body`; null if the points are degenerate. */
  addConvexHullTo(body: RAPIER.RigidBody, points: Float32Array): RAPIER.Collider | null {
    const desc = RAPIER.ColliderDesc.convexHull(points);
    return desc ? this.addCollider(desc, body) : null;
  }

  removeCollider(collider: RAPIER.Collider): void {
    if (this._disposed) return;
    if (this.rayExclude === collider) this.rayExclude = null;
    this.world.removeCollider(collider, false);
    this.dirty = true;
  }

  /** Removes the body and every collider attached to it. */
  removeBody(body: RAPIER.RigidBody): void {
    if (this._disposed) return;
    if (this.rayExclude && this.rayExclude.parent()?.handle === body.handle) this.rayExclude = null;
    this.world.removeRigidBody(body);
    this.dirty = true;
  }

  private addCollider(desc: RAPIER.ColliderDesc, parent?: RAPIER.RigidBody): RAPIER.Collider {
    const c = this.world.createCollider(desc, parent);
    this.dirty = true;
    return c;
  }

  step(dt: number): void {
    this.world.timestep = dt;
    this.world.step();
    this.dirty = false;
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.rayExclude = null;
    this.world.free();
  }
}
