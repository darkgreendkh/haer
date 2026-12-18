import * as THREE from 'three';
import type { Ambience } from '../../audio/AmbienceDirector';
import type { SoundKit } from '../../audio/kit';
import type { Surface } from '../../audio/sfxLibrary';
import { LIGHTING, PORTAL, RENDER } from '../../config';
import type { FrameContext, GameScene, SceneContext, SpawnPoint, StillPose } from '../../core/GameScene';
import type { Interactable } from '../../interact/Interactable';
import { PhysicsWorld } from '../../physics/PhysicsWorld';
import type { PlayerController } from '../../player/PlayerController';
import type { Portal } from '../../portal/Portal';
import { PortalDoor } from '../../portal/PortalDoor';
import { disposeObject3D } from '../../render/dispose';
import { precompile } from '../../render/precompile';
import { followShadow } from '../../render/shadowFollow';
import type { Box } from '../interior/layout';
import type { RoomBuild } from '../RoomBuild';
import type { Anchor, Waypoint } from './types';

export interface ReturnDoorSpec {
  anchor: Anchor;
  /** Lintel gem colour: this world's WORLD_DIAL colour. */
  gemColor: number;
  /** Optional light spilling out of the doorway while it is open (intensity = openness x maxIntensity). */
  spill?: { color: number; maxIntensity: number };
}

export interface KeyLightSpec {
  color: number;
  intensity: number;
  /** Direction toward the light (normalised at use). */
  direction: THREE.Vector3;
}

/** Door leaf and frame colours shared with the hall's magic door. */
const DOOR_LEAF = 0x523520;
const DOOR_FRAME = 0xc99c47;

/**
 * Base for the worlds behind the magic door: one shadow-casting key light that follows the player, a return door
 * to the castle hall, interactables, colliders, staged load, update and disposal, spawn, still pose, debug hooks.
 * Subclasses lay out their world in build().
 */
export abstract class WorldScene implements GameScene {
  abstract readonly id: string;
  readonly scene = new THREE.Scene();

  /** Set in build(): __goPlace(name) teleports to the last waypoint of places[name]. */
  protected places: Record<string, Waypoint[]> = {};
  /** Set in build(): the still pose looks from the spawn eye toward this point. */
  protected stillTarget = new THREE.Vector3();
  /** Set in build(): this world's background sound (see AmbienceDirector). */
  protected ambience?: (kit: SoundKit) => Ambience;
  /** Set in build(): what is underfoot, for footsteps (null = silent footsteps). */
  protected ground?: (p: THREE.Vector3Like) => Surface | null;

  private _physics?: PhysicsWorld;
  private ctx?: SceneContext;
  private keyLight?: THREE.DirectionalLight;
  private keyDir?: THREE.Vector3;
  private returnAnchor?: Anchor;
  private readonly _portals: Portal[] = [];
  private readonly _interactables: Interactable[] = [];
  private readonly updaters: Array<(frame: FrameContext) => void> = [];
  private readonly disposers: Array<() => void> = [];
  private askedPreloadInterior = false;

  get physics(): PhysicsWorld {
    if (!this._physics) throw new Error(`${this.id}: physics read before load()`);
    return this._physics;
  }

  get interactables(): readonly Interactable[] {
    return this._interactables;
  }

  get portals(): readonly Portal[] {
    return this._portals;
  }

  addInteractable(item: Interactable): void {
    this._interactables.push(item);
  }

  createAmbience(kit: SoundKit): Ambience | null {
    return this.ambience?.(kit) ?? null;
  }

  surfaceAt(p: THREE.Vector3Like): Surface | null {
    return this.ground ? this.ground(p) : 'earth';
  }

  /** Creates the physics world, awaits build(), then precompiles (the GameScene contract). */
  async load(ctx: SceneContext, _spawnId?: string): Promise<void> {
    this.ctx = ctx;
    const physics = new PhysicsWorld();
    this._physics = physics;
    await this.build(ctx, physics);
    await precompile(ctx.renderer, this.scene, ctx.camera, ctx.renderTarget);
  }

  /** Lays out the world; yield (await ctx.yieldFrame()) between stages so no stage runs long. */
  protected abstract build(ctx: SceneContext, physics: PhysicsWorld): Promise<void>;

  /** The one shadow-casting light; shadow set up from LIGHTING; follows the player every update. */
  protected addKeyLight(spec: KeyLightSpec): THREE.DirectionalLight {
    if (this.keyLight) throw new Error(`${this.id}: a world has exactly one key light`);
    const dir = spec.direction.clone().normalize();
    const light = new THREE.DirectionalLight(spec.color, spec.intensity);
    light.castShadow = true;
    light.shadow.intensity = LIGHTING.shadowIntensity;
    light.shadow.bias = LIGHTING.shadowBias;
    light.shadow.normalBias = LIGHTING.shadowNormalBias;
    light.shadow.mapSize.set(RENDER.shadowMapSize, RENDER.shadowMapSize);
    Object.assign(light.shadow.camera, {
      left: -LIGHTING.shadowHalfExtent,
      right: LIGHTING.shadowHalfExtent,
      top: LIGHTING.shadowHalfExtent,
      bottom: -LIGHTING.shadowHalfExtent,
      near: LIGHTING.shadowNear,
      far: LIGHTING.shadowFar,
    });
    light.shadow.camera.updateProjectionMatrix();
    followShadow(light, new THREE.Vector3(), dir);
    this.scene.add(light, light.target);
    this.keyLight = light;
    this.keyDir = dir;
    return light;
  }

  /**
   * PortalDoor 'magic-door' back to the hall's magic door, opening only once the interior is ready; a lintel gem
   * in this world's colour; an optional spill light whose intensity follows the door's openness.
   */
  protected addReturnDoor(spec: ReturnDoorSpec): PortalDoor {
    const ctx = this.ctx!;
    const door = new PortalDoor({
      id: 'magic-door',
      anchor: spec.anchor,
      physics: this.physics,
      target: () => ({ sceneId: 'interior', portalId: 'magic-door' }),
      ready: () => ctx.isReady('interior'),
      preparingPrompt: '城堡那边正在准备…',
      leafColor: DOOR_LEAF,
      frameColor: DOOR_FRAME,
    });

    // Clear of the frame (lintel top at doorHeight + 0.12) and just proud of the wall, so no tip shows in the doorway.
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), new THREE.MeshBasicMaterial({ color: spec.gemColor }));
    gem.name = 'return-door-gem';
    gem.position.set(0, PORTAL.doorHeight + 0.32, -PORTAL.wallDepth - 0.06);
    door.group.add(gem);

    let spill: THREE.PointLight | undefined;
    if (spec.spill) {
      // Just outside the threshold (0.6 m along local -Z, 1.6 m up); added at intensity 0, only intensity changes.
      spill = new THREE.PointLight(spec.spill.color, 0, 12, 1.4);
      spill.name = 'return-door-light';
      spill.castShadow = false;
      spill.position.set(0, 1.6, -0.6);
      door.group.add(spill);
    }
    const maxIntensity = spec.spill?.maxIntensity ?? 0;

    this.scene.add(door.group);
    this.addInteractable(door.interactable);
    this._portals.push(door);
    this.returnAnchor = spec.anchor;
    this.onUpdate((frame) => {
      door.update(frame.dt, frame.player);
      if (spill) spill.intensity = door.openness * maxIntensity;
    });
    this.onDispose(() => {
      spill?.dispose();
      door.dispose();
    });
    return door;
  }

  /** Adds group and lights to the scene, interactables, colliders into physics, update and dispose. */
  protected addBuild(build: RoomBuild): void {
    this.scene.add(build.group);
    for (const l of build.lights) this.scene.add(l);
    for (const item of build.interactables) this.addInteractable(item);
    if (build.colliders) this.addColliders(build.colliders);
    this.onUpdate((frame) => build.update(frame.dt, frame.elapsed));
    this.onDispose(() => build.dispose());
  }

  protected addColliders(boxes: readonly Box[]): void {
    const physics = this.physics;
    for (const c of boxes) {
      physics.addBox(
        { x: c.center[0], y: c.center[1], z: c.center[2] },
        { x: c.size[0] / 2, y: c.size[1] / 2, z: c.size[2] / 2 },
        c.rotY ?? 0,
        c.tiltX ?? 0,
        { guard: c.guard },
      );
    }
  }

  protected onUpdate(fn: (frame: FrameContext) => void): void {
    this.updaters.push(fn);
  }

  protected onDispose(fn: () => void): void {
    this.disposers.push(fn);
  }

  /** 1.5 m outside the return door, yaw = anchor.rotY. Throws before load(). */
  getSpawn(_spawnId?: string): SpawnPoint {
    const a = this.returnAnchor;
    if (!a) throw new Error(`${this.id}: getSpawn() before load()`);
    const [x, y, z] = a.position;
    return {
      position: new THREE.Vector3(x - 1.5 * Math.sin(a.rotY), y, z - 1.5 * Math.cos(a.rotY)),
      yaw: a.rotY,
    };
  }

  stillPose(): StillPose {
    const spawn = this.getSpawn('magic-door');
    return {
      eye: new THREE.Vector3(spawn.position.x, spawn.position.y + 1.6, spawn.position.z),
      target: this.stillTarget.clone(),
      feet: spawn.position.clone(),
    };
  }

  debugHooks(player: PlayerController): Record<string, unknown> {
    return {
      __player: player,
      __scene: this.scene,
      __goPlace: (name: string) => {
        const path = this.places[name];
        if (!path || path.length === 0) return null;
        const end = path[path.length - 1];
        player.teleport(new THREE.Vector3(...end), 0);
        return end;
      },
    };
  }

  /** First call asks ctx.preload('interior'); then key-light follow, then the onUpdate callbacks in order. */
  update(frame: FrameContext): void {
    if (!this.askedPreloadInterior && this.ctx) {
      this.askedPreloadInterior = true;
      this.ctx.preload('interior');
    }
    if (this.keyLight && this.keyDir) followShadow(this.keyLight, frame.player, this.keyDir);
    for (let i = 0; i < this.updaters.length; i++) this.updaters[i](frame);
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers.length = 0;
    this.updaters.length = 0;
    this._interactables.length = 0;
    this._portals.length = 0;
    disposeObject3D(this.scene);
    this.keyLight?.dispose();
    this.keyLight = undefined;
    this._physics?.dispose();
  }
}
