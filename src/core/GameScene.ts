import type * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

export interface SpawnPoint { position: THREE.Vector3; yaw: number }
export interface SceneContext { renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera }

export interface GameScene {
  readonly id: string;
  readonly scene: THREE.Scene;
  /** Created inside load(). */
  readonly physics: PhysicsWorld;
  load(ctx: SceneContext): Promise<void>;
  /** Unknown ids fall back to 'default'. */
  getSpawn(spawnId?: string): SpawnPoint;
  update(dt: number, elapsed: number): void;
  /** Releases geometries, materials, textures and the physics world. */
  dispose(): void;
}

export type SceneFactory = () => GameScene;
