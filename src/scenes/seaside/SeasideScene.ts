import * as THREE from 'three';
import { LIGHTING, RENDER, SEASIDE } from '../../config';
import type { FrameContext, GameScene, SceneContext, SpawnPoint, StillPose } from '../../core/GameScene';
import type { Interactable } from '../../interact/Interactable';
import { PhysicsWorld } from '../../physics/PhysicsWorld';
import type { PlayerController } from '../../player/PlayerController';
import type { Portal } from '../../portal/Portal';
import { PortalDoor } from '../../portal/PortalDoor';
import { disposeObject3D } from '../../render/dispose';
import { precompile } from '../../render/precompile';
import { followShadow } from '../../render/shadowFollow';
import { createClouds } from '../grassland/clouds';
import { HORIZON_COLOR, createSky } from '../grassland/sky';
import { SEASIDE_PALETTE, createSeasideLayout, type SeasideLayout } from './layout';
import { buildSeasideClutter, createSeasideProps } from './props';
import { createSea } from './sea';
import {
  buildReturnDoorGem,
  buildSeasideHouseGroup,
  buildSeasideQuayAndPier,
  buildSeasideTerrain,
  buildSeasideVista,
  disableFrustumCulling,
  populateSeasideColliders,
  populateSeasideHeightfield,
} from './town';

/** Low-west warm afternoon sun direction for the seaside town. */
const SEASIDE_SUN_DIR = new THREE.Vector3(-0.82, 0.42, 0.39).normalize();

export class SeasideScene implements GameScene {
  readonly id = 'seaside';
  readonly scene = new THREE.Scene();

  private _physics?: PhysicsWorld;
  private _layout?: SeasideLayout;
  private _ctx?: SceneContext;
  private sun?: THREE.DirectionalLight;
  private sky?: ReturnType<typeof createSky>;
  private clouds?: ReturnType<typeof createClouds>;
  private sea?: ReturnType<typeof createSea>;
  private readonly _portals: Portal[] = [];
  private readonly _interactables: Interactable[] = [];
  private readonly updaters: Array<(dt: number, elapsed: number, player: THREE.Vector3) => void> = [];
  private readonly disposers: Array<() => void> = [];
  private askedPreloadInterior = false;

  get physics(): PhysicsWorld {
    if (!this._physics) throw new Error('SeasideScene.physics read before load()');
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

  async load(ctx: SceneContext, _spawnId?: string): Promise<void> {
    this._ctx = ctx;

    // Stage 1: Layout
    const layout = createSeasideLayout(SEASIDE.seed);
    this._layout = layout;
    await ctx.yieldFrame();

    // Stage 2: Sky, clouds, fog, and warm afternoon lighting
    this.scene.background = HORIZON_COLOR.clone();
    this.scene.fog = new THREE.Fog(HORIZON_COLOR, 90, 560);

    const hemi = new THREE.HemisphereLight(0xdbeaff, 0x8a7d68, 0.72);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe8c2, 3.6);
    sun.castShadow = true;
    sun.shadow.intensity = LIGHTING.shadowIntensity;
    sun.shadow.bias = LIGHTING.shadowBias;
    sun.shadow.normalBias = LIGHTING.shadowNormalBias;
    sun.shadow.mapSize.set(RENDER.shadowMapSize, RENDER.shadowMapSize);
    Object.assign(sun.shadow.camera, {
      left: -LIGHTING.shadowHalfExtent,
      right: LIGHTING.shadowHalfExtent,
      top: LIGHTING.shadowHalfExtent,
      bottom: -LIGHTING.shadowHalfExtent,
      near: LIGHTING.shadowNear,
      far: LIGHTING.shadowFar,
    });
    sun.shadow.camera.updateProjectionMatrix();
    followShadow(sun, new THREE.Vector3(0, 3, 4), SEASIDE_SUN_DIR);
    this.scene.add(sun, sun.target);
    this.sun = sun;

    this.sky = createSky();
    this.scene.add(this.sky.mesh);
    this.clouds = createClouds(SEASIDE.seed, 6);
    disableFrustumCulling(this.clouds.group);
    this.scene.add(this.clouds.group);
    await ctx.yieldFrame();

    // Stage 3: Coastal terrain
    this.scene.add(buildSeasideTerrain(layout));
    await ctx.yieldFrame();

    // Stage 4: Stone quay & pier
    this.scene.add(buildSeasideQuayAndPier(layout));
    await ctx.yieldFrame();

    // Stage 5: Colourful houses (3 street-segment meshes, yielding between each)
    this.scene.add(buildSeasideHouseGroup(layout, 'north'));
    await ctx.yieldFrame();
    this.scene.add(buildSeasideHouseGroup(layout, 'west'));
    await ctx.yieldFrame();
    this.scene.add(buildSeasideHouseGroup(layout, 'east'));
    await ctx.yieldFrame();

    // Stage 6: Distant vista (lighthouse + islands) & return door gem
    this.scene.add(buildSeasideVista(layout, SEASIDE.seed));
    this.scene.add(buildReturnDoorGem(layout));
    await ctx.yieldFrame();

    // Stage 7: Animated sea plane
    this.sea = createSea(layout.seaLevel);
    this.scene.add(this.sea.mesh);
    await ctx.yieldFrame();

    // Stage 8: Physics heightfield
    const physics = new PhysicsWorld();
    this._physics = physics;
    populateSeasideHeightfield(layout, physics);
    await ctx.yieldFrame();

    // Stage 9: Physics static colliders
    populateSeasideColliders(layout, physics);
    await ctx.yieldFrame();

    // Stage 10: Return portal door
    const returnDoor = new PortalDoor({
      id: 'magic-door',
      anchor: layout.returnDoor,
      physics,
      target: () => ({ sceneId: 'interior', portalId: 'magic-door' }),
      ready: () => ctx.isReady('interior'),
      preparingPrompt: '城堡那边正在准备…',
      unavailablePrompt: '这扇门后还什么都没有',
      leafColor: SEASIDE_PALETTE.woodDark,
      frameColor: SEASIDE_PALETTE.brass,
    });
    this.scene.add(returnDoor.group);
    this.addInteractable(returnDoor.interactable);
    this._portals.push(returnDoor);
    this.updaters.push((dt, _elapsed, player) => returnDoor.update(dt, player));
    this.disposers.push(() => returnDoor.dispose());
    await ctx.yieldFrame();

    // Stage 11: Static harbour clutter
    this.scene.add(buildSeasideClutter(layout));
    await ctx.yieldFrame();

    // Stage 12: Interactive props and seagulls
    const props = createSeasideProps(layout, false);
    this.scene.add(props.group);
    for (const l of props.lights) this.scene.add(l);
    for (const item of props.interactables) this.addInteractable(item);
    if (props.colliders) {
      for (const c of props.colliders) {
        physics.addBox(
          { x: c.center[0], y: c.center[1], z: c.center[2] },
          { x: c.size[0] / 2, y: c.size[1] / 2, z: c.size[2] / 2 },
          c.rotY ?? 0,
          c.tiltX ?? 0,
        );
      }
    }
    this.updaters.push((dt, elapsed) => props.update(dt, elapsed));
    this.disposers.push(() => props.dispose());
    await ctx.yieldFrame();

    // Stage 11: Precompile shaders into the linear scene target
    await precompile(ctx.renderer, this.scene, ctx.camera, ctx.renderTarget);
  }

  getSpawn(_spawnId?: string): SpawnPoint {
    const rd = this._layout?.returnDoor ?? { position: [0, 6.0, 26.0] as [number, number, number], rotY: 0 };
    return {
      position: new THREE.Vector3(rd.position[0], rd.position[1], rd.position[2] - 1.5),
      yaw: 0,
    };
  }

  stillPose(): StillPose {
    const spawn = this.getSpawn('magic-door');
    return {
      eye: new THREE.Vector3(spawn.position.x, spawn.position.y + 1.6, spawn.position.z),
      target: new THREE.Vector3(0, 2.2, -16),
      feet: spawn.position.clone(),
    };
  }

  debugHooks(player: PlayerController): Record<string, unknown> {
    const layout = this._layout;
    return {
      __player: player,
      __goPlace: (place: 'plaza' | 'quay' | 'pier') => {
        const path = layout?.paths[place];
        if (!path || path.length === 0) return null;
        const end = path[path.length - 1];
        player.teleport(new THREE.Vector3(...end), 0);
        return end;
      },
    };
  }

  update(frame: FrameContext): void {
    if (!this.askedPreloadInterior && this._ctx) {
      this.askedPreloadInterior = true;
      this._ctx.preload('interior');
    }
    this.sky?.update(frame.elapsed);
    this.clouds?.update(frame.dt);
    this.sea?.update(frame.elapsed);
    if (this.sun) followShadow(this.sun, frame.player, SEASIDE_SUN_DIR);
    for (let i = 0; i < this.updaters.length; i++) {
      this.updaters[i](frame.dt, frame.elapsed, frame.player);
    }
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers.length = 0;
    this.updaters.length = 0;
    this._interactables.length = 0;
    this._portals.length = 0;
    this.sea?.dispose();
    this.sea = undefined;
    disposeObject3D(this.scene);
    this.sun?.dispose();
    this.sun = undefined;
    this._physics?.dispose();
  }
}
