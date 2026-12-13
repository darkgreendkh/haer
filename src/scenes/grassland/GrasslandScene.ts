import * as THREE from 'three';
import { LIGHTING, RENDER, WORLD } from '../../config';
import type { GameScene, SceneContext, SpawnPoint } from '../../core/GameScene';
import { PhysicsWorld } from '../../physics/PhysicsWorld';
import { createPaintedMaterial } from '../../render/painted';
import { createCastlePlaceholder } from './castlePlaceholder';
import { buildTerrainMesh, createHeightFn, sampleHeightGrid } from './terrain';

const heightAt = createHeightFn(WORLD.seed);

/** Milestone-1 prototype: procedural terrain, grey-box castle, boundary wall. */
export class GrasslandScene implements GameScene {
  readonly id = 'grassland';
  readonly scene = new THREE.Scene();
  physics!: PhysicsWorld;

  async load(_ctx: SceneContext): Promise<void> {
    this.scene.background = new THREE.Color(0x9ec9e8);
    this.scene.fog = new THREE.Fog(0x9ec9e8, RENDER.fogNear, RENDER.fogFar);

    this.scene.add(new THREE.HemisphereLight(LIGHTING.hemiSky, LIGHTING.hemiGround, LIGHTING.hemiIntensity));
    const sun = new THREE.DirectionalLight(LIGHTING.sunColor, LIGHTING.sunIntensity);
    sun.target.position.set(0, 0, -30);
    sun.position.copy(sun.target.position)
      .addScaledVector(new THREE.Vector3(...LIGHTING.sunDirection).normalize(), LIGHTING.sunDistance);
    sun.castShadow = true;
    sun.shadow.intensity = LIGHTING.shadowIntensity;
    sun.shadow.normalBias = LIGHTING.shadowNormalBias;
    sun.shadow.mapSize.set(RENDER.shadowMapSize, RENDER.shadowMapSize);
    Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 250 });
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

    const castle = createCastlePlaceholder(heightAt);
    this.scene.add(castle.group);
    for (const c of castle.colliders) {
      this.physics.addBox(c.center, c.halfExtents, c.rotationY ?? 0, c.tiltX ?? 0);
    }
  }

  getSpawn(_spawnId?: string): SpawnPoint {
    return { position: new THREE.Vector3(0, heightAt(0, 0), 0), yaw: 0 };
  }

  update(_dt: number, _elapsed: number): void {}

  dispose(): void {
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
