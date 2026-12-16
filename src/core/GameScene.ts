import type * as THREE from 'three';
import type { Ambience } from '../audio/AmbienceDirector';
import type { SoundKit } from '../audio/kit';
import type { Surface } from '../audio/sfxLibrary';
import type { BreathState } from './BreathRhythm';
import type { WindFrame } from './WindField';
import type { Interactable } from '../interact/Interactable';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PlayerController } from '../player/PlayerController';
import type { SeatSpec } from '../player/Seat';
import type { Portal } from '../portal/Portal';

export interface SpawnPoint { position: THREE.Vector3; yaw: number }

export interface FrameContext {
  dt: number;
  elapsed: number;
  /** Player feet position; owned by the caller, never modify. */
  player: THREE.Vector3;
  camera: THREE.PerspectiveCamera;
  /**
   * True when the scene is only being seen through an open portal while the player is in another scene (the portal
   * system's remote update): `player` and `camera` are then mapped through the portal, so nothing the player's
   * presence causes (footprints, splashes) should happen.
   */
  remote?: boolean;
  /** Slow breathing rhythm active while the player sits quietly (H1). */
  breath?: BreathState;
  /** Global rolling wind signal unifying foliage, clouds, flags and chimes (L1). */
  wind?: WindFrame;
  /** Current seat id when the player is sitting quietly, else null (W4, W6). */
  seatedId?: string | null;
}

export interface SceneContext {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  /** The composer's scene target: shaders compiled against it match what is actually rendered. */
  renderTarget: THREE.WebGLRenderTarget | null;
  /** Asks the manager to switch scenes (ignored while a switch is running). */
  goTo(id: string, spawnId?: string): void;
  /** Starts loading `id` in the background (no fade). No-op if it is resident or already loading. */
  preload(id: string): void;
  /** True once `id` has finished loading and is resident. */
  isReady(id: string): boolean;
  /** Disposes `id` if it is resident and not current; cancels a pending load. */
  release(id: string): void;
  has(id: string): boolean;
  /** Resolves on a later macrotask; scenes that may load in the background await it between build stages. */
  yieldFrame(): Promise<void>;
  /** Seats the player gently on a bench or overlook spot (W4). Optional for headless test contexts. */
  sit?(seat: SeatSpec): void;
  /** True while the player is seated (W4). */
  isSitting?(): boolean;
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
  /** Seamless doorway portals in this scene. */
  readonly portals?: readonly Portal[];
  /** Fixed camera for ?still=1. */
  stillPose?(): StillPose;
  /** Background sound while this is the current scene (see AmbienceDirector); scenes without one are silent. */
  createAmbience?(kit: SoundKit): Ambience | null;
  /** What is underfoot at `p`, for footsteps (default 'earth', null = silent footsteps). */
  surfaceAt?(p: THREE.Vector3Like): Surface | null;
  /** Console hooks for ?debug=1; installed on enter, removed when the scene is left. */
  debugHooks?(player: PlayerController): Record<string, unknown>;
  /** Optional Phase 2/3 comfort & ritual hooks (keeps portal worlds lazily code-split). */
  setReducedMotion?(reduced: boolean): void;
  setTimeOfDay?(t: number): void;
  /** Current time-of-day phase in [0, 1) for scenes whose light moves (M2 remembers it). */
  getTimeOfDay?(): number;
  setWeather?(mode: 'auto' | 'clear' | 'sunshower' | 'rainbow'): void;
  spawnRelease?(): void;
  placeKeptLight?(pos: THREE.Vector3): void | boolean;
  waitForNextGlow?(): void;
}

export type SceneFactory = () => GameScene | Promise<GameScene>;
