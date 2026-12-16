import * as THREE from 'three';
import { SEASIDE } from '../../config';
import type { SceneContext } from '../../core/GameScene';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import { createClouds } from '../grassland/clouds';
import { HORIZON_COLOR, createSky } from '../grassland/sky';
import { WORLD_DIAL } from '../interior/magicDoorState';
import { WorldScene } from '../world/WorldScene';
import { addHeightfield } from '../world/terrain';
import { createSeasideLayout } from './layout';
import { buildSeasideClutter, createSeasideProps } from './props';
import { createSea } from './sea';
import {
  TERRAIN_SAMPLES,
  TERRAIN_SIZE,
  buildSeasideHouseGroup,
  buildSeasideQuayAndPier,
  buildSeasideTerrain,
  buildSeasideVista,
  disableFrustumCulling,
  populateSeasideColliders,
} from './town';

/** Low-west warm afternoon sun direction for the seaside town. */
const SEASIDE_SUN_DIR = new THREE.Vector3(-0.82, 0.42, 0.39).normalize();

const GEM_COLOR = WORLD_DIAL.find((w) => w.id === 'seaside')!.color;

export class SeasideScene extends WorldScene {
  readonly id = 'seaside';

  protected async build(ctx: SceneContext, physics: PhysicsWorld): Promise<void> {
    // Stage 1: Layout
    const layout = createSeasideLayout(SEASIDE.seed);
    this.places = layout.paths;
    this.stillTarget = new THREE.Vector3(0, 2.2, -16);
    await ctx.yieldFrame();

    // Stage 2: Sky, clouds, fog, and warm afternoon lighting
    this.scene.background = HORIZON_COLOR.clone();
    this.scene.fog = new THREE.Fog(HORIZON_COLOR, 90, 560);
    this.scene.add(new THREE.HemisphereLight(0xdbeaff, 0x8a7d68, 0.72));
    this.addKeyLight({ color: 0xffe8c2, intensity: 3.6, direction: SEASIDE_SUN_DIR });

    const sky = createSky();
    this.scene.add(sky.mesh);
    const clouds = createClouds(SEASIDE.seed, 6);
    disableFrustumCulling(clouds.group);
    this.scene.add(clouds.group);
    this.onUpdate((frame) => {
      sky.update(frame.elapsed);
      const cloudWind = frame.wind ? 0.8 + 0.45 * frame.wind.macro : 1;
      clouds.update(frame.dt, cloudWind);
    });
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

    // Stage 6: Distant vista (lighthouse + islands)
    this.scene.add(buildSeasideVista(layout, SEASIDE.seed));
    await ctx.yieldFrame();

    // Stage 7: Animated sea plane
    const sea = createSea(layout.seaLevel);
    this.scene.add(sea.mesh);
    this.onUpdate((frame) => {
      const b = frame.breath && frame.breath.active > 0 ? frame.breath.active * (frame.breath.value - 0.5) * 2 : 0;
      sea.update(frame.elapsed, b);
    });
    this.onDispose(() => sea.dispose());
    await ctx.yieldFrame();

    // Stage 8: Physics heightfield
    addHeightfield(physics, layout.landHeightAt, TERRAIN_SIZE, TERRAIN_SAMPLES);
    await ctx.yieldFrame();

    // Stage 9: Physics static colliders
    populateSeasideColliders(layout, physics);
    await ctx.yieldFrame();

    // Stage 10: Return portal door and its lintel gem
    this.addReturnDoor({ anchor: layout.returnDoor, gemColor: GEM_COLOR });
    await ctx.yieldFrame();

    // Stage 11: Static harbour clutter
    this.scene.add(buildSeasideClutter(layout));
    await ctx.yieldFrame();

    // Stage 12: Interactive props, sea-facing bench seat and seagulls
    this.addBuild(createSeasideProps(layout, false, { sit: ctx.sit, isSitting: ctx.isSitting }));
    await ctx.yieldFrame();
  }
}
