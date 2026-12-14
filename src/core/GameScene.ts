import type * as THREE from 'three';
import type { Interactable } from '../interact/Interactable';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PlayerController } from '../player/PlayerController';

export interface SpawnPoint { position: THREE.Vector3; yaw: number }

export interface FrameContext {
  dt: number;
  elapsed: number;
  /** Player feet position; owned by the caller, never modify. */
  player: THREE.Vector3;
  camera: THREE.PerspectiveCamera;
}

export interface SceneContext {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  /** The composer's scene target: shaders compiled against it match what is actually rendered. */
  renderTarget: THREE.WebGLRenderTarget | null;
  /** Asks the manager to switch scenes (ignored while a switch is running). */
  goTo(id: string, spawnId?: string): void;
}

export interface StillPose {
  eye: THREE.Vector3;
  target: THREE.Vector3;
  feet: THREE.Vector3;
}

export interface GameScene {
  readonly id: string;
  readonly scene: THREE.Scene;
  /** Created inside load(); reading it earlier throws. */
  readonly physics: PhysicsWorld;
  /**
   * Builds the scene. CONTRACT: the last step must be `await precompile(ctx.renderer, this.scene, ctx.camera, ctx.renderTarget)`
   * (src/render/precompile.ts) so shaders are compiled and style textures uploaded behind the loading fade,
   * not on the first visible frame.
   */
  load(ctx: SceneContext, spawnId?: string): Promise<void>;
  /** Unknown ids fall back to 'default'. */
  getSpawn(spawnId?: string): SpawnPoint;
  update(frame: FrameContext): void;
  /** Releases geometries, materials, textures and the physics world. */
  dispose(): void;
  /** Things the crosshair can pick. */
  readonly interactables?: readonly Interactable[];
  /** Fixed camera for ?still=1. */
  stillPose?(): StillPose;
  /** Console hooks for ?debug=1; installed on enter, removed when the scene is left. */
  debugHooks?(player: PlayerController): Record<string, unknown>;
}

export type SceneFactory = () => GameScene;
