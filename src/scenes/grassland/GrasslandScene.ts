import * as THREE from 'three';
import { RENDER, WORLD } from '../../config';
import type { GameScene, SceneContext, SpawnPoint } from '../../core/GameScene';
import { PhysicsWorld } from '../../physics/PhysicsWorld';
import { createCastlePlaceholder } from './castlePlaceholder';

const heightAt = (_x: number, _z: number): number => 0;

/** Milestone-1 prototype: flat ground, grey-box castle, boundary wall. */
export class GrasslandScene implements GameScene {
  readonly id = 'grassland';
  readonly scene = new THREE.Scene();
  physics!: PhysicsWorld;

  async load(_ctx: SceneContext): Promise<void> {
    this.scene.background = new THREE.Color(0x9ec9e8);
    this.scene.fog = new THREE.Fog(0x9ec9e8, RENDER.fogNear, RENDER.fogFar);

    this.scene.add(new THREE.HemisphereLight(0xdfefff, 0x4a6a35, 0.9));
    const sun = new THREE.DirectionalLight(0xfff1d0, 2.2);
    sun.position.set(50, 80, -10);
    sun.target.position.set(0, 0, -30);
    sun.castShadow = true;
    sun.shadow.mapSize.set(RENDER.shadowMapSize, RENDER.shadowMapSize);
    Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 250 });
    this.scene.add(sun, sun.target);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD.terrainSize, WORLD.terrainSize),
      new THREE.MeshStandardMaterial({ color: 0x5f8f3f, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.physics = new PhysicsWorld();
    // Flat ground: a big box whose top face is y = 0.
    this.physics.addBox({ x: 0, y: -1, z: 0 }, { x: WORLD.terrainSize / 2, y: 1, z: WORLD.terrainSize / 2 });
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
