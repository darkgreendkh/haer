import * as THREE from 'three';
import type { Ambience } from '../../audio/AmbienceDirector';
import type { SoundKit } from '../../audio/kit';
import type { Surface } from '../../audio/sfxLibrary';
import { LIGHTING, RENDER, WORLD } from '../../config';
import type { FrameContext, GameScene, SceneContext, SpawnPoint, StillPose } from '../../core/GameScene';
import type { Interactable } from '../../interact/Interactable';
import { PhysicsWorld } from '../../physics/PhysicsWorld';
import type { PlayerController } from '../../player/PlayerController';
import { disposeObject3D } from '../../render/dispose';
import { createPaintedMaterial } from '../../render/painted';
import { precompile } from '../../render/precompile';
import { followShadow } from '../../render/shadowFollow';
import { stillCameraPose } from '../../ui/still';
import { Castle } from './castle/Castle';
import { createClouds } from './clouds';
import { type GrassField, createGrassField } from './grass';
import { type Props, createProps } from './props';
import { HORIZON_COLOR, SUN_DIRECTION, createSky } from './sky';
import { createGrasslandAmbience } from './sound';
import { buildTerrainMesh, createHeightFn, sampleHeightGrid } from './terrain';

export const heightAt = createHeightFn(WORLD.seed);

/** Shadow-casting key light built from LIGHTING (add both the light and its target to the scene). */
export function createSunLight(): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(LIGHTING.sunColor, LIGHTING.sunIntensity);
  sun.target.position.set(...LIGHTING.sunTarget);
  sun.position.copy(sun.target.position)
    .addScaledVector(SUN_DIRECTION, LIGHTING.sunDistance);
  sun.castShadow = true;
  sun.shadow.intensity = LIGHTING.shadowIntensity;
  sun.shadow.bias = LIGHTING.shadowBias;
  sun.shadow.normalBias = LIGHTING.shadowNormalBias;
  sun.shadow.mapSize.set(RENDER.shadowMapSize, RENDER.shadowMapSize);
  const e = LIGHTING.shadowHalfExtent;
  Object.assign(sun.shadow.camera, { left: -e, right: e, top: e, bottom: -e, near: LIGHTING.shadowNear, far: LIGHTING.shadowFar });
  sun.shadow.camera.updateProjectionMatrix();
  return sun;
}

/** Milestone-1 prototype: watercolour sky and clouds, procedural terrain, wind-blown grass, the walking castle, boundary wall. */
export class GrasslandScene implements GameScene {
  readonly id = 'grassland';
  readonly scene = new THREE.Scene();
  private _physics?: PhysicsWorld;
  private sun?: THREE.DirectionalLight;
  private sky?: ReturnType<typeof createSky>;
  private clouds?: ReturnType<typeof createClouds>;
  private grass?: GrassField;
  private props?: Props;
  private _castle?: Castle;
  /** Cached so the per-frame read in main.ts allocates nothing. */
  private _interactables: readonly Interactable[] = [];

  /** Created in load(); throws before that instead of handing out undefined. */
  get physics(): PhysicsWorld {
    if (!this._physics) throw new Error('GrasslandScene.physics read before load()');
    return this._physics;
  }

  async load(ctx: SceneContext, spawnId?: string): Promise<void> {
    // The sky dome covers the background; the clear colour is only a fallback and matches the fog.
    this.scene.background = HORIZON_COLOR.clone();
    this.scene.fog = new THREE.Fog(HORIZON_COLOR, RENDER.fogNear, RENDER.fogFar);
    this.sky = createSky();
    this.clouds = createClouds(WORLD.seed);
    this.scene.add(this.sky.mesh, this.clouds.group);

    this.scene.add(new THREE.HemisphereLight(LIGHTING.hemiSky, LIGHTING.hemiGround, LIGHTING.hemiIntensity));
    const sun = createSunLight();
    this.sun = sun;
    this.scene.add(sun, sun.target);

    this.scene.add(
      buildTerrainMesh(
        heightAt,
        WORLD.terrainSize,
        WORLD.terrainSegments,
        createPaintedMaterial({ vertexColors: true }),
      ),
    );

    const physics = new PhysicsWorld();
    this._physics = physics;
    const samples = WORLD.terrainSegments + 1;
    physics.addHeightfield(sampleHeightGrid(heightAt, WORLD.terrainSize, samples), samples, WORLD.terrainSize);
    physics.addBoundaryWall(WORLD.wallRadius, 30);

    this.grass = createGrassField({ heightAt, seed: WORLD.seed });
    this.scene.add(this.grass.object);

    // Walks castleRoute; its root must stay at the scene root with an identity transform.
    this._castle = new Castle(physics, heightAt);
    this._castle.onEnter = () => ctx.goTo('interior', 'front-door');
    this.scene.add(this._castle.object);
    this._interactables = [this._castle.door];

    this.props = createProps(heightAt, WORLD.seed);
    this.scene.add(this.props.group);
    for (const c of this.props.colliders) {
      if (c.kind === 'box') physics.addBox(c.center, c.halfExtents, c.rotationY ?? 0);
      else physics.addCylinder(c.center, c.radius, c.halfHeight);
    }

    // Fill every grass chunk around spawn now (about 90 ms), behind the loading fade.
    const spawnPos = this.getSpawn(spawnId).position;
    this.grass.prefill(spawnPos);
    followShadow(sun, spawnPos);

    await precompile(ctx.renderer, this.scene, ctx.camera, ctx.renderTarget);
  }

  /** The walking castle (created in load()); undefined before that. */
  get castle(): Castle | undefined { return this._castle; }

  get interactables(): readonly Interactable[] {
    return this._interactables;
  }

  getSpawn(spawnId?: string): SpawnPoint {
    if (spawnId === 'castle-exit') {
      const porch = this._castle?.porchSpawn();
      if (porch) return porch;
    }
    return { position: new THREE.Vector3(0, heightAt(0, 0), 0), yaw: 0 };
  }

  createAmbience(kit: SoundKit): Ambience {
    return createGrasslandAmbience(kit);
  }

  /** Grass, or wood when up on the castle's porch and stairs. */
  surfaceAt(p: THREE.Vector3Like): Surface {
    return p.y > heightAt(p.x, p.z) + 0.35 ? 'wood' : 'grass';
  }

  stillPose(): StillPose {
    const pose = stillCameraPose(heightAt);
    return { eye: pose.position, target: pose.target, feet: pose.feet };
  }

  debugHooks(player: PlayerController): Record<string, unknown> {
    const castle = this._castle;
    return {
      __castle: castle,
      __player: player,
      __teleport: (x: number, z: number, yaw = 0) => player.teleport(new THREE.Vector3(x, heightAt(x, z), z), yaw),
      __toCastle: () => {
        const exit = castle?.exitSpawn();
        if (exit) player.teleport(exit.position, exit.yaw);
        return exit ?? null;
      },
    };
  }

  update(frame: FrameContext): void {
    this.sky?.update(frame.elapsed);
    this.clouds?.update(frame.dt);
    this.grass?.update(frame.elapsed, frame.player);
    this.props?.update(frame.elapsed);
    this._castle?.update(frame.dt, frame.elapsed, frame.player);
    if (this.sun) followShadow(this.sun, frame.player);
  }

  dispose(): void {
    // Castle first: it removes its kinematic bodies while the physics world is still alive.
    this._castle?.dispose();
    this._castle = undefined;
    this._interactables = [];
    // Grass first: it removes its pooled chunk meshes and frees the shared geometry and material once.
    this.grass?.dispose();
    this.props?.dispose();
    disposeObject3D(this.scene);
    this._physics?.dispose();
  }
}
