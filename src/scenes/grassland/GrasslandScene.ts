import * as THREE from 'three';
import { LIGHTING, RENDER, WORLD } from '../../config';
import type { GameScene, SceneContext, SpawnPoint } from '../../core/GameScene';
import { PhysicsWorld } from '../../physics/PhysicsWorld';
import { createPaintedMaterial } from '../../render/painted';
import { createCastlePlaceholder } from './castlePlaceholder';
import { createClouds } from './clouds';
import { type GrassField, createGrassField } from './grass';
import { type Props, createProps } from './props';
import { HORIZON_COLOR, SUN_DIRECTION, createSky } from './sky';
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

/** Milestone-1 prototype: watercolour sky and clouds, procedural terrain, wind-blown grass, grey-box castle, boundary wall. */
export class GrasslandScene implements GameScene {
  readonly id = 'grassland';
  readonly scene = new THREE.Scene();
  physics!: PhysicsWorld;
  /** Player feet position; main.ts copies it in before each update(). */
  readonly playerPosition = new THREE.Vector3();
  private sky?: ReturnType<typeof createSky>;
  private clouds?: ReturnType<typeof createClouds>;
  private grass?: GrassField;
  private props?: Props;

  async load(_ctx: SceneContext): Promise<void> {
    // The sky dome covers the background; the clear colour is only a fallback and matches the fog.
    this.scene.background = HORIZON_COLOR.clone();
    this.scene.fog = new THREE.Fog(HORIZON_COLOR, RENDER.fogNear, RENDER.fogFar);
    this.sky = createSky();
    this.clouds = createClouds(WORLD.seed);
    this.scene.add(this.sky.mesh, this.clouds.group);

    this.scene.add(new THREE.HemisphereLight(LIGHTING.hemiSky, LIGHTING.hemiGround, LIGHTING.hemiIntensity));
    const sun = createSunLight();
    this.scene.add(sun, sun.target);

    this.scene.add(
      buildTerrainMesh(
        heightAt,
        WORLD.terrainSize,
        WORLD.terrainSegments,
        createPaintedMaterial({ vertexColors: true }),
      ),
    );

    this.physics = new PhysicsWorld();
    const samples = WORLD.terrainSegments + 1;
    this.physics.addHeightfield(sampleHeightGrid(heightAt, WORLD.terrainSize, samples), samples, WORLD.terrainSize);
    this.physics.addBoundaryWall(WORLD.wallRadius, 30);

    this.grass = createGrassField({ heightAt, seed: WORLD.seed });
    this.scene.add(this.grass.object);
    this.playerPosition.copy(this.getSpawn().position);

    const castle = createCastlePlaceholder(heightAt);
    this.scene.add(castle.group);
    for (const c of castle.colliders) {
      this.physics.addBox(c.center, c.halfExtents, c.rotationY ?? 0, c.tiltX ?? 0);
    }

    this.props = createProps(heightAt, WORLD.seed);
    this.scene.add(this.props.group);
    for (const c of this.props.colliders) {
      if (c.kind === 'box') this.physics.addBox(c.center, c.halfExtents!, c.rotationY ?? 0);
      else this.physics.addCylinder(c.center, c.radius!, c.halfHeight!);
    }

    // Fill every grass chunk around spawn now (about 90 ms), behind the loading fade.
    this.grass.prefill(this.playerPosition);
  }

  getSpawn(_spawnId?: string): SpawnPoint {
    return { position: new THREE.Vector3(0, heightAt(0, 0), 0), yaw: 0 };
  }

  update(dt: number, elapsed: number): void {
    this.sky?.update(elapsed);
    this.clouds?.update(dt);
    this.grass?.update(elapsed, this.playerPosition);
    this.props?.update(elapsed);
  }

  dispose(): void {
    // Grass first: it removes its pooled chunk meshes and frees the shared geometry and material once.
    this.grass?.dispose();
    this.props?.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) m.dispose();
      }
    });
    this.physics?.dispose();
  }
}
