import * as THREE from 'three';
import { SNOWPEAK } from '../../config';
import type { SceneContext } from '../../core/GameScene';
import { activeComfort } from '../../core/settings';
import { createSeasonDrift } from '../grassland/seasonDrift';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import { createClouds } from '../grassland/clouds';
import { createSky } from '../grassland/sky';
import { WORLD_DIAL } from '../interior/magicDoorState';
import { createSoaringEagle } from '../world/creatures';
import { ReleaseRitualSystem } from '../world/releaseRitual';
import { WorldScene } from '../world/WorldScene';
import { createWorldSeason } from '../world/worldSeason';
import { addHeightfield } from '../world/terrain';
import { createCloudSea } from './cloudsea';
import { createFootprints } from './footprints';
import { FOG_FAR, FOG_NEAR, SUN_DIR, createSnowpeakLayout } from './layout';
import { buildSnowpeakClutter, createSnowpeakProps } from './props';
import {
  TERRAIN_SAMPLES,
  TERRAIN_SIZE,
  buildDistantPeaks,
  buildHut,
  buildRidgeRocks,
  buildSnowpeakTerrain,
  buildSummitFrame,
} from './summit';
import { SNOWPEAK_SEASON, SNOWPEAK_SURFACE } from './season';
import { createSnowpeakAmbience } from './sound';
import { WIND_DIR, type Wind, createDrift, createPrayerFlags, createWind } from './wind';

const HORIZON = new THREE.Color(0xdfe9f2);
const ZENITH = new THREE.Color(0x3f78c0);
const SUN_GLOW = new THREE.Color(0xfff4de);

const GEM_COLOR = WORLD_DIAL.find((w) => w.id === 'snowpeak')!.color;

/**
 * 雪山山顶: a wide snowy ridge above a sea of clouds, a stone hut with the return door, prayer flags, drifting snow,
 * footprints and seven interactables (props.ts).
 */
export class SnowpeakScene extends WorldScene {
  readonly id = 'snowpeak';
  readonly wind: Wind = createWind();
  private rituals: ReleaseRitualSystem | null = null;
  private paperOrigin = new THREE.Vector3(-2.6, 1.3, -10);

  /** H2: Release a folded slip of paper onto the alpine breeze above the cloud sea. */
  spawnWindPaper(): void {
    this.rituals?.spawn('paper', this.paperOrigin, WIND_DIR);
  }

  spawnRelease(): void {
    this.spawnWindPaper();
  }

  protected async build(ctx: SceneContext, physics: PhysicsWorld): Promise<void> {
    // Stage 1: layout
    const layout = createSnowpeakLayout(SNOWPEAK.seed);
    this.places = layout.paths;
    this.ambience = (kit) => createSnowpeakAmbience(kit, { windStrength: () => this.wind.strength.value });
    this.ground = () => 'snow';
    // Frame the ascending ridge, foreground prayer flags, flanking sea of clouds and distant mountain range together.
    this.stillTarget = new THREE.Vector3(layout.summit[0], layout.summit[1] - 4.5, layout.summit[2]);
    this.paperOrigin.set(-2.6, layout.hut.deck.max.y + 1.25, layout.hut.deck.min.z - 0.6);
    await ctx.yieldFrame();

    // Stage 2: plateau sky, distant pale-blue fog, warm sun and cool alpine hemisphere fill
    const background = HORIZON.clone();
    const fog = new THREE.Fog(HORIZON.clone(), FOG_NEAR, FOG_FAR);
    this.scene.background = background;
    this.scene.fog = fog;
    this.scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x9aa6b8, 0.8));
    const sun = this.addKeyLight({ color: 0xfff6ea, intensity: 4.2, direction: SUN_DIR });
    const baseSun = sun.color.clone();
    // L6: the summit is white all year; its season shows in the light, the spindrift and a few winter flakes.
    const season = createWorldSeason('snowpeak', SNOWPEAK_SURFACE, SNOWPEAK_SEASON);
    const look = season.look;
    const sky = createSky({
      horizon: HORIZON,
      zenith: ZENITH,
      glowColor: SUN_GLOW,
      glowDir: SUN_DIR,
      discRadius: 0,
      stars: 0,
      wash: 0.8,
    });
    this.scene.add(sky.mesh);
    this.onUpdate((frame) => {
      this.wind.update(frame.dt);
      if (season.refresh()) {
        background.copy(HORIZON).multiply(look.horizon);
        fog.color.copy(background);
        (sky.uniforms.uHorizon.value as THREE.Color).copy(HORIZON).multiply(look.horizon);
        (sky.uniforms.uZenith.value as THREE.Color).copy(ZENITH).multiply(look.zenith);
        sun.color.copy(baseSun).multiply(look.sun);
        sun.intensity = 4.2 * look.sunIntensity;
      }
      sky.update(frame.elapsed);
    });
    await ctx.yieldFrame();

    // Stage 3: ridge terrain
    this.scene.add(buildSnowpeakTerrain(layout));
    await ctx.yieldFrame();

    // Stage 4: stone-and-timber hut and wooden front deck
    this.scene.add(buildHut(layout));
    await ctx.yieldFrame();

    // Stage 5: summit bell frame and corner tie posts
    this.scene.add(buildSummitFrame(layout));
    await ctx.yieldFrame();

    // Stage 6: bare rock outcrops and overlook stones
    this.scene.add(buildRidgeRocks(layout));
    await ctx.yieldFrame();

    // Stage 7: distant snow peaks rising out of the cloud sea
    this.scene.add(buildDistantPeaks(layout, SNOWPEAK.seed));
    await ctx.yieldFrame();

    // Stage 8: a dozen-odd cumulus clouds around the cloud sea, all puffs in one instanced draw call
    const clouds = createClouds(SNOWPEAK.seed + 19, 16, {
      color: 0xbac3cf,
      minHeight: layout.cloudSeaY - 6,
      maxHeight: layout.cloudSeaY + 14,
      fieldRadius: 540,
      merged: true,
    });
    this.scene.add(clouds.group);
    this.onUpdate((frame) => {
      const cloudWind = frame.wind ? 0.8 + 0.45 * frame.wind.macro : 1;
      clouds.update(frame.dt, cloudWind);
    });
    await ctx.yieldFrame();

    // Stage 9: sea of clouds (+ L4 gentle vertical cloud-sea tide, L2 soaring alpine eagle, H2 wind paper)
    const cloudSea = createCloudSea(layout, HORIZON);
    const eagle = createSoaringEagle(new THREE.Vector3(0, layout.summit[1] + 22, -20), 42);
    this.rituals = new ReleaseRitualSystem();
    this.scene.add(cloudSea.mesh, eagle.mesh, this.rituals.group);
    this.onUpdate((frame) => {
      const b = frame.breath && frame.breath.active > 0 ? frame.breath.active * (frame.breath.value - 0.5) * 2 : 0;
      cloudSea.update(frame.elapsed, b);
      cloudSea.mesh.position.y = layout.cloudSeaY + Math.sin(frame.elapsed * 0.026) * 3.2;
      eagle.update(frame.elapsed);
      this.rituals?.update(frame.dt, frame.elapsed);
    });
    this.onDispose(() => {
      cloudSea.dispose();
      eagle.dispose();
      this.rituals?.dispose();
      this.rituals = null;
    });
    await ctx.yieldFrame();

    // Stage 10: prayer flags
    const flags = createPrayerFlags(layout.flagLines, this.wind);
    this.scene.add(flags.mesh);
    this.onUpdate((frame) => flags.update(frame.elapsed));
    this.onDispose(() => flags.dispose());
    await ctx.yieldFrame();

    // Stage 11: wind-blown snow drift
    const drift = createDrift(this.wind);
    const flakes = createSeasonDrift(SNOWPEAK.seed, {
      name: 'snowpeak-season-drift',
      shelters: [new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...layout.hut.center), new THREE.Vector3(...layout.hut.size))],
    });
    this.scene.add(drift.points, flakes.points);
    const grains = SNOWPEAK.drift;
    let shownGrains = -1;
    this.onUpdate((frame) => {
      const n = Math.round(grains * Math.min(1, look.spindrift));
      if (n !== shownGrains) {
        drift.points.geometry.setDrawRange(0, n);
        shownGrains = n;
      }
      drift.update(frame.dt, frame.elapsed, frame.camera.position);
      flakes.update(
        frame.elapsed,
        frame.camera.position,
        { petals: 0, leaves: 0, snow: look.snow },
        { wind: Math.min(1, this.wind.strength.value), light: 1, reducedMotion: activeComfort.reducedMotion },
      );
    });
    this.onDispose(() => {
      drift.dispose();
      flakes.dispose();
    });
    await ctx.yieldFrame();

    // Stage 12: snow footprints
    const footprints = createFootprints(layout);
    this.scene.add(footprints.mesh);
    // Seen through the open magic door from the hall, `player` is the hall's feet mapped into this world: age the
    // prints but never stamp new ones (no feet are on this snow).
    this.onUpdate((frame) => footprints.update(frame.dt, frame.player, frame.remote === true));
    this.onDispose(() => footprints.dispose());
    await ctx.yieldFrame();

    // Stage 13: interactables — bell, snowman, ice axe, cairn, lantern, snowy pine, sled and lookout bench
    this.addBuild(createSnowpeakProps(layout, this.wind, { sit: ctx.sit, isSitting: ctx.isSitting }));
    await ctx.yieldFrame();

    // Stage 14: clutter that does nothing — woodpile, shovel, crate, signpost, loose stones
    const clutter = buildSnowpeakClutter(layout);
    this.scene.add(clutter.mesh);
    this.addColliders(clutter.colliders);
    await ctx.yieldFrame();

    // Stage 15: terrain heightfield
    addHeightfield(physics, layout.landHeightAt, TERRAIN_SIZE, TERRAIN_SAMPLES);
    await ctx.yieldFrame();

    // Stage 16: structure, rock and cliff-railing colliders; the railings and the boundary wall are invisible guards
    this.addColliders(layout.colliders);
    physics.addBoundaryWall(100, 100, 64, { guard: true });
    await ctx.yieldFrame();

    // Stage 17: return door in the hut's south wall
    this.addReturnDoor({ anchor: layout.returnDoor, gemColor: GEM_COLOR });
  }
}
