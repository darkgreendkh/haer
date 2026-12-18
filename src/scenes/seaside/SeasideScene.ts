import * as THREE from 'three';
import { SEASIDE } from '../../config';
import type { SceneContext } from '../../core/GameScene';
import { activeComfort } from '../../core/settings';
import { seasonalize } from '../../render/seasonalPainted';
import { createSeasonDrift } from '../grassland/seasonDrift';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import { createClouds } from '../grassland/clouds';
import { HORIZON_COLOR, createSky } from '../grassland/sky';
import { WORLD_DIAL } from '../interior/magicDoorState';
import { WorldScene } from '../world/WorldScene';
import { createWorldSeason } from '../world/worldSeason';
import { createSunbathingCat } from '../world/creatures';
import { ReleaseRitualSystem } from '../world/releaseRitual';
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
import { SEASIDE_SEASON, SEASIDE_SURFACE } from './season';
import { createSeasideAmbience } from './sound';

/** Low-west warm afternoon sun direction for the seaside town. */
const SEASIDE_SUN_DIR = new THREE.Vector3(-0.82, 0.42, 0.39).normalize();

const GEM_COLOR = WORLD_DIAL.find((w) => w.id === 'seaside')!.color;

export class SeasideScene extends WorldScene {
  readonly id = 'seaside';
  private releases?: ReleaseRitualSystem;
  private seaLevelY = 0;

  /** H2: Releases a folded paper boat gliding out past the pier into the sea. */
  spawnPaperBoat(): void {
    this.releases?.spawn('boat', new THREE.Vector3(-4.2, this.seaLevelY + 0.04, -14.5), new THREE.Vector3(-0.12, 0, -1));
  }

  spawnRelease(): void {
    this.spawnPaperBoat();
  }

  protected async build(ctx: SceneContext, physics: PhysicsWorld): Promise<void> {
    // Stage 1: Layout
    const layout = createSeasideLayout(SEASIDE.seed);
    this.seaLevelY = layout.seaLevel;
    this.places = layout.paths;
    this.ambience = (kit) => createSeasideAmbience(kit);
    this.ground = () => null;
    this.stillTarget = new THREE.Vector3(0, 2.2, -16);
    // L6: the town's own season (golden headlands in autumn, snow on the roofs in winter), by the calendar.
    const season = createWorldSeason('seaside', SEASIDE_SURFACE, SEASIDE_SEASON);
    const su = season.uniforms;
    const look = season.look;
    await ctx.yieldFrame();

    // Stage 2: Sky, clouds, fog, and warm afternoon lighting (V1: gently warms toward golden sunset over time)
    const horizonBase = HORIZON_COLOR.clone();
    const horizonSunset = new THREE.Color(0xebaa82);
    const zenithBase = new THREE.Color(0x7fa8d6);
    const zenithSunset = new THREE.Color(0x526b9e);
    const sunBase = new THREE.Color(0xffe8c2);
    const sunSunset = new THREE.Color(0xffbe7e);
    const fog = new THREE.Fog(horizonBase.clone(), 90, 560);
    this.scene.background = horizonBase.clone();
    this.scene.fog = fog;
    this.scene.add(new THREE.HemisphereLight(0xdbeaff, 0x8a7d68, 0.72));
    const keyLight = this.addKeyLight({ color: 0xffe8c2, intensity: 3.6, direction: SEASIDE_SUN_DIR });

    const sky = createSky();
    this.scene.add(sky.mesh);
    const clouds = createClouds(SEASIDE.seed, 6);
    disableFrustumCulling(clouds.group);
    this.scene.add(clouds.group);
    const curHorizon = new THREE.Color();
    const curZenith = new THREE.Color();
    const curCloudTint = new THREE.Color();
    const sunsetCloudTint = new THREE.Color(0xffd2b4);
    const whiteTint = new THREE.Color(0xffffff);
    this.onUpdate((frame) => {
      // Gentle 12-minute oscillation between sunny afternoon and golden coastal sunset.
      const golden = 0.5 - 0.5 * Math.cos((frame.elapsed * Math.PI * 2) / 720);
      season.refresh();
      curHorizon.copy(horizonBase).lerp(horizonSunset, golden * 0.72).multiply(look.horizon);
      curZenith.copy(zenithBase).lerp(zenithSunset, golden * 0.65).multiply(look.zenith);
      (this.scene.background as THREE.Color).copy(curHorizon);
      fog.color.copy(curHorizon);
      (sky.uniforms.uHorizon.value as THREE.Color).copy(curHorizon);
      (sky.uniforms.uZenith.value as THREE.Color).copy(curZenith);
      keyLight.color.copy(sunBase).lerp(sunSunset, golden * 0.75).multiply(look.sun);
      keyLight.intensity = (3.6 - golden * 0.65) * look.sunIntensity;
      curCloudTint.copy(whiteTint).lerp(sunsetCloudTint, golden * 0.7);
      clouds.setTint(curCloudTint);
      sky.update(frame.elapsed);
      const cloudWind = frame.wind ? 0.8 + 0.45 * frame.wind.macro : 1;
      clouds.update(frame.dt, cloudWind);
    });
    await ctx.yieldFrame();

    // Stage 3: Coastal terrain
    this.scene.add(seasonalize(buildSeasideTerrain(layout), 'ground', su));
    await ctx.yieldFrame();

    // Stage 4: Stone quay & pier
    this.scene.add(seasonalize(buildSeasideQuayAndPier(layout), 'snowcap', su));
    await ctx.yieldFrame();

    // Stage 5: Colourful houses (3 street-segment meshes, yielding between each)
    this.scene.add(seasonalize(buildSeasideHouseGroup(layout, 'north'), 'snowcap', su));
    await ctx.yieldFrame();
    this.scene.add(seasonalize(buildSeasideHouseGroup(layout, 'west'), 'snowcap', su));
    await ctx.yieldFrame();
    this.scene.add(seasonalize(buildSeasideHouseGroup(layout, 'east'), 'snowcap', su));
    await ctx.yieldFrame();

    // Stage 6: Distant vista (lighthouse + islands)
    this.scene.add(seasonalize(buildSeasideVista(layout, SEASIDE.seed), 'evergreen', su));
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
    this.scene.add(seasonalize(buildSeasideClutter(layout), 'snowcap', su));
    const drift = createSeasonDrift(SEASIDE.seed, { name: 'seaside-season-drift' });
    this.scene.add(drift.points);
    this.onUpdate((frame) => {
      drift.update(
        frame.elapsed,
        frame.camera.position,
        { petals: look.petals, leaves: look.leaves, snow: look.snow },
        { wind: frame.wind?.macro ?? 0.5, light: 0.95, reducedMotion: activeComfort.reducedMotion },
      );
    });
    this.onDispose(() => drift.dispose());
    await ctx.yieldFrame();

    // Stage 12: Interactive props, sea-facing bench seat and seagulls + L2 sunbathing cat + H2 paper boat release
    this.addBuild(createSeasideProps(layout, false, { sit: ctx.sit, isSitting: ctx.isSitting }));
    const cat = createSunbathingCat(new THREE.Vector3(-10.4, 1.6, 1.8), 0.55);
    this.scene.add(cat.group);
    this.onUpdate((frame) => cat.update(frame.elapsed));
    this.onDispose(() => cat.dispose());

    const releases = new ReleaseRitualSystem();
    this.releases = releases;
    this.scene.add(releases.group);
    this.onUpdate((frame) => releases.update(frame.dt, frame.elapsed));
    this.onDispose(() => {
      releases.dispose();
      this.releases = undefined;
    });
    await ctx.yieldFrame();
  }
}
