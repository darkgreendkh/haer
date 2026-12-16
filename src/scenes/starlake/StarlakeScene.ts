import * as THREE from 'three';
import { STARLAKE } from '../../config';
import type { SceneContext } from '../../core/GameScene';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import { createSky } from '../grassland/sky';
import { WORLD_DIAL } from '../interior/magicDoorState';
import { RippleRings } from '../world/ripples';
import { WorldScene } from '../world/WorldScene';
import { addHeightfield } from '../world/terrain';
import { createFireflies } from './fireflies';
import { createLake } from './lake';
import { FOG_FAR, FOG_NEAR, createStarlakeLayout } from './layout';
import { buildStarlakeClutter, createStarlakeProps } from './props';
import {
  TERRAIN_SAMPLES,
  TERRAIN_SIZE,
  buildBoathouseAndJetty,
  buildReeds,
  buildStarlakeTerrain,
  buildTreeline,
  buildTrees,
} from './shore';
import { createStarlakeAmbience } from './sound';

/** Toward the moon: low over the far (south) shore and a little east, seen across the lake from the boathouse. */
const MOON_DIR = new THREE.Vector3(0.35, 0.48, -0.8).normalize();
const HORIZON = new THREE.Color(0x2a3560);
const ZENITH = new THREE.Color(0x0b1030);
/** Moon disc: well above the bloom threshold. */
const MOON_GLOW = new THREE.Color(0xf6f0dc).multiplyScalar(1.4);

const GEM_COLOR = WORLD_DIAL.find((w) => w.id === 'starlake')!.color;

/** 星空下的湖: a still lake under the stars, a boathouse with the return door, a jetty, a firefly meadow. */
export class StarlakeScene extends WorldScene {
  readonly id = 'starlake';

  protected async build(ctx: SceneContext, physics: PhysicsWorld): Promise<void> {
    // Stage 1: layout
    const layout = createStarlakeLayout(STARLAKE.seed);
    this.places = layout.paths;
    this.ambience = (kit) => createStarlakeAmbience(kit);
    const j = layout.jetty;
    this.ground = (p) =>
      Math.abs(p.x - j.from[0]) <= j.width / 2 + 0.1 && p.z <= Math.max(j.from[1], j.to[1]) && p.z >= Math.min(j.from[1], j.to[1]) && p.y >= j.deckY - 0.3
        ? 'wood'
        : 'earth';
    this.stillTarget = new THREE.Vector3(2, 3.5, -25);
    await ctx.yieldFrame();

    // Stage 2: night sky, fog, moonlight
    this.scene.background = HORIZON.clone();
    this.scene.fog = new THREE.Fog(HORIZON, FOG_NEAR, FOG_FAR);
    this.scene.add(new THREE.HemisphereLight(0x3a4a7a, 0x1a1f2e, STARLAKE.hemiIntensity));
    this.addKeyLight({ color: 0xc8d4ff, intensity: STARLAKE.moonIntensity, direction: MOON_DIR });
    const sky = createSky({
      horizon: HORIZON,
      zenith: ZENITH,
      glowColor: MOON_GLOW,
      glowDir: MOON_DIR,
      discRadius: 0.03,
      stars: 1,
      wash: 0.6,
    });
    this.scene.add(sky.mesh);
    this.onUpdate((frame) => sky.update(frame.elapsed));
    await ctx.yieldFrame();

    // Stage 3: terrain
    this.scene.add(buildStarlakeTerrain(layout));
    await ctx.yieldFrame();

    // Stage 4: the lake
    const ripples = new RippleRings(STARLAKE.ripples);
    const lake = createLake(layout, sky.uniforms, ripples);
    this.scene.add(lake.mesh);
    this.onUpdate((frame) => lake.update(frame.elapsed));
    this.onDispose(() => lake.dispose());
    await ctx.yieldFrame();

    // Stage 5: boathouse and jetty
    this.scene.add(buildBoathouseAndJetty(layout));
    await ctx.yieldFrame();

    // Stage 6: pines on the wooded hillside and the distant treeline
    const pines = buildTrees(layout, STARLAKE.seed, 'hillside');
    this.scene.add(pines.mesh, buildTreeline(layout));
    await ctx.yieldFrame();

    // Stage 7: trees and rocks by the shore
    const shoreTrees = buildTrees(layout, STARLAKE.seed, 'shore');
    this.scene.add(shoreTrees.mesh);
    await ctx.yieldFrame();

    // Stage 8: reed beds
    this.scene.add(buildReeds(layout, STARLAKE.seed));
    await ctx.yieldFrame();

    // Stage 9: fireflies and motes
    const flies = createFireflies(layout, STARLAKE.seed);
    this.scene.add(flies.fireflies, flies.motes);
    // Remote frames keep them wandering but scatter nothing: that player is not in this world.
    this.onUpdate((frame) => flies.update(frame.dt, frame.elapsed, frame.remote ? null : frame.player));
    this.onDispose(() => flies.dispose());
    await ctx.yieldFrame();

    // Stage 10: interactables (lanterns, boat, skipping stones, telescope, wind chime)
    this.addBuild(createStarlakeProps(layout, { sky: sky.uniforms, lake, ripples }));
    await ctx.yieldFrame();

    // Stage 11: clutter by the boathouse
    const clutter = buildStarlakeClutter(layout);
    this.scene.add(clutter.mesh);
    this.addColliders(clutter.colliders);
    await ctx.yieldFrame();

    // Stage 12: physics
    addHeightfield(physics, layout.landHeightAt, TERRAIN_SIZE, TERRAIN_SAMPLES);
    this.addColliders(layout.colliders);
    this.addColliders(pines.colliders);
    this.addColliders(shoreTrees.colliders);
    physics.addBoundaryWall(STARLAKE.playableHalf + 3, 40);
    await ctx.yieldFrame();

    // Stage 13: the return door; the hall's warm light spills onto the night shore while it is open
    this.addReturnDoor({ anchor: layout.returnDoor, gemColor: GEM_COLOR, spill: { color: 0xffd9a0, maxIntensity: 2.5 } });
  }
}
