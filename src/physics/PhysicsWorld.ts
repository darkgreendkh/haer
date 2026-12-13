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

export class PhysicsWorld {
  readonly world: RAPIER.World;
  private _disposed = false;
  private dirty = false;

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

  /** Adds a static box, optionally yawed about Y and (applied first) tilted about X. */
  addBox(center: THREE.Vector3Like, halfExtents: THREE.Vector3Like, rotationY = 0, tiltX = 0): void {
    _euler.set(tiltX, rotationY, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    const desc = RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setTranslation(center.x, center.y, center.z)
      .setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w });
    this.addCollider(desc);
  }

  addCylinder(center: THREE.Vector3Like, radius: number, halfHeight: number): void {
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius).setTranslation(center.x, center.y, center.z);
    this.addCollider(desc);
  }

  /** Ring of thin boxes whose inner faces lie on (or just inside) `radius`; spans y in [-height, height]. */
  addBoundaryWall(radius: number, height: number, segments = 64): void {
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
      );
    }
  }

  /**
   * Returns the y of the first surface hit by a downward ray, or null.
   * Kinematic bodies (the player capsule) are excluded, so only static geometry is hit.
   * Never moves bodies: a pending kinematic translation stays pending.
   */
  castRayDown(x: number, z: number, fromY = 1000): number | null {
    // Rapier's broad phase (used by ray casts) only learns about new colliders on step().
    // Refresh it with a zero-length step so no body advances.
    if (this.dirty) {
      const dt = this.world.timestep;
      this.world.timestep = 0;
      this.world.step();
      this.world.timestep = dt;
      this.dirty = false;
    }
    const ray = new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, fromY + 1000, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
    return hit ? fromY - hit.timeOfImpact : null;
  }

  private addCollider(desc: RAPIER.ColliderDesc): void {
    this.world.createCollider(desc);
    this.dirty = true;
  }

  step(dt: number): void {
    this.world.timestep = dt;
    this.world.step();
    this.dirty = false;
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.world.free();
  }
}
