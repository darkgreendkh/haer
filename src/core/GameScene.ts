import type * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

export interface SpawnPoint { position: THREE.Vector3; yaw: number }
export interface SceneContext { renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera }

export interface GameScene {
  readonly id: string;
  readonly scene: THREE.Scene;
  /** Created inside load(); reading it earlier throws. */
  readonly physics: PhysicsWorld;
  /** Scenes that react to the player expose this; the main loop copies the player's feet position in before update(). */
  readonly playerPosition?: THREE.Vector3;
  /**
   * Builds the scene. CONTRACT: the last step must be `await precompile(ctx.renderer, this.scene, ctx.camera)`
   * (src/render/precompile.ts) so shaders are compiled and style textures uploaded behind the loading fade,
   * not on the first visible frame.
   */
  load(ctx: SceneContext): Promise<void>;
  /** Unknown ids fall back to 'default'. */
  getSpawn(spawnId?: string): SpawnPoint;
  update(dt: number, elapsed: number): void;
  /** Releases geometries, materials, textures and the physics world. */
  dispose(): void;
}

export type SceneFactory = () => GameScene;
