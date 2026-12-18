import * as THREE from 'three';
import { STARLAKE } from '../../config';
import type { SceneContext } from '../../core/GameScene';
import { activeComfort } from '../../core/settings';
import { seasonalize } from '../../render/seasonalPainted';
import { createSeasonDrift } from '../grassland/seasonDrift';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import { createSky } from '../grassland/sky';
import { WORLD_DIAL } from '../interior/magicDoorState';
import { createLakeFishLeap } from '../world/creatures';
import { KeptLightsGroup } from '../world/keptLights';
import { ReleaseRitualSystem } from '../world/releaseRitual';
import { RippleRings } from '../world/ripples';
import { WorldScene } from '../world/WorldScene';
import { createWorldSeason } from '../world/worldSeason';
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
import { STARLAKE_SEASON, STARLAKE_SURFACE } from './season';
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
  private rituals: ReleaseRitualSystem | null = null;
  private keptLights: KeptLightsGroup | null = null;
  private moonRiseTarget = 0;
  private moonRiseOffset = 0;
  private lanternOrigin = new THREE.Vector3(-2.0, 0.02, -3.5);

  /** H2: Release a warm glowing paper lantern onto the starlit lake. */
  spawnPaperLantern(): void {
    this.rituals?.spawn('lantern', this.lanternOrigin, new THREE.Vector3(0.05, 0, -1));
  }

  spawnRelease(): void {
    this.spawnPaperLantern();
  }

  /** H3: Leave a small persistent warm light on the shore or jetty. */
  placeKeptLight(pos: THREE.Vector3): boolean {
    return this.keptLights ? this.keptLights.place(pos) : false;
  }

  /** H4: Gently draw the moon higher above the lake for a luminous moonrise moment. */
  waitForMoonrise(): void {
    this.moonRiseTarget = this.moonRiseTarget < 0.14 ? 0.18 : 0.02;
  }

  waitForNextGlow(): void {
    this.waitForMoonrise();
  }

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
    this.lanternOrigin.set(-2.0, layout.waterY + 0.02, layout.boathouse.z0 - 3.5);
    // L6: the lake's own season (spring blossom, autumn reeds and leaves, winter snow on the shore), by the calendar.
    const season = createWorldSeason('starlake', STARLAKE_SURFACE, STARLAKE_SEASON);
    const su = season.uniforms;
    await ctx.yieldFrame();

    // Stage 2: night sky, fog, moonlight
    this.scene.background = HORIZON.clone();
    this.scene.fog = new THREE.Fog(HORIZON, FOG_NEAR, FOG_FAR);
    const hemi = new THREE.HemisphereLight(0x3a4a7a, 0x1a1f2e, STARLAKE.hemiIntensity);
    this.scene.add(hemi);
    const moon = this.addKeyLight({ color: 0xc8d4ff, intensity: STARLAKE.moonIntensity, direction: MOON_DIR });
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
    this.scene.add(seasonalize(buildStarlakeTerrain(layout), 'ground', su));
    await ctx.yieldFrame();

    // Stage 4: the lake (+ L5 gentle shoreline ripples as the player walks near the water's edge)
    const ripples = new RippleRings(STARLAKE.ripples);
    const lake = createLake(layout, sky.uniforms, ripples);
    this.scene.add(lake.mesh);
    let lastShoreRipple = -Infinity;
    let prevPx = NaN;
    let prevPz = NaN;
    const moonDir = MOON_DIR.clone();
    this.onUpdate((frame) => {
      // V1 + H4: gentle moonrise drift across the night sky, plus player-triggered calm moonrise.
      this.moonRiseOffset += (this.moonRiseTarget - this.moonRiseOffset) * Math.min(1, frame.dt * 0.45);
      const rise = 0.08 * Math.sin(frame.elapsed * 0.0022) + this.moonRiseOffset;
      moonDir.set(MOON_DIR.x - rise * 0.4, MOON_DIR.y + rise, MOON_DIR.z).normalize();
      (sky.uniforms.uSunDir.value as THREE.Vector3).copy(moonDir);

      lake.update(frame.elapsed);
      if (!frame.remote) {
        const px = frame.player.x;
        const pz = frame.player.z;
        const moved = Number.isNaN(prevPx) ? 0 : Math.hypot(px - prevPx, pz - prevPz);
        prevPx = px;
        prevPz = pz;
        if (moved > 0.015 && frame.elapsed - lastShoreRipple >= 0.45) {
          const ang = Math.atan2(pz, px);
          const shoreR = layout.shoreRadiusAt(ang);
          const r = Math.hypot(px, pz);
          if (r <= shoreR + 2.2 && frame.player.y < layout.waterY + 1.0) {
            const rx = Math.cos(ang) * (shoreR - 0.6);
            const rz = Math.sin(ang) * (shoreR - 0.6);
            ripples.spawn(rx, rz, 0.55);
            lastShoreRipple = frame.elapsed;
          }
        }
      }
    });
    this.onDispose(() => lake.dispose());
    await ctx.yieldFrame();

    // Stage 5: boathouse and jetty
    this.scene.add(seasonalize(buildBoathouseAndJetty(layout), 'snowcap', su));
    await ctx.yieldFrame();

    // Stage 6: pines on the wooded hillside and the distant treeline
    const pines = buildTrees(layout, STARLAKE.seed, 'hillside');
    this.scene.add(seasonalize(pines.mesh, 'evergreen', su), buildTreeline(layout));
    await ctx.yieldFrame();

    // Stage 7: trees and rocks by the shore
    const shoreTrees = buildTrees(layout, STARLAKE.seed, 'shore');
    this.scene.add(seasonalize(shoreTrees.mesh, 'foliage', su));
    await ctx.yieldFrame();

    // Stage 8: reed beds
    this.scene.add(seasonalize(buildReeds(layout, STARLAKE.seed), 'foliage', su));
    await ctx.yieldFrame();

    // Stage 9: fireflies, motes, occasional leaping lake fish (L2), paper lanterns (H2) and kept lights (H3)
    const flies = createFireflies(layout, STARLAKE.seed);
    const fish = createLakeFishLeap(layout.waterY, ripples, STARLAKE.seed);
    this.rituals = new ReleaseRitualSystem();
    this.keptLights = new KeptLightsGroup('starlake');
    const drift = createSeasonDrift(STARLAKE.seed, { name: 'starlake-season-drift' });
    this.scene.add(flies.fireflies, flies.motes, fish.mesh, this.rituals.group, this.keptLights.group, drift.points);
    const look = season.look;
    const fireflyCount = STARLAKE.fireflies;
    const baseHemi = hemi.color.clone();
    // Remote frames keep them wandering but scatter nothing: that player is not in this world.
    this.onUpdate((frame) => {
      if (season.refresh()) {
        const n = Math.round(fireflyCount * Math.min(1, look.fireflies));
        flies.fireflies.geometry.setDrawRange(0, n);
        flies.fireflies.visible = n > 0;
        moon.intensity = STARLAKE.moonIntensity * look.moon;
        hemi.color.copy(baseHemi).multiply(look.fill);
      }
      drift.update(
        frame.elapsed,
        frame.camera.position,
        { petals: look.petals, leaves: look.leaves, snow: look.snow },
        { wind: frame.wind?.macro ?? 0.5, light: 0.32, reducedMotion: activeComfort.reducedMotion },
      );
      flies.update(frame.dt, frame.elapsed, frame.remote ? null : frame.player);
      fish.update(frame.dt, frame.elapsed);
      this.rituals?.update(frame.dt, frame.elapsed);
      this.keptLights?.update(frame.elapsed);
    });
    this.onDispose(() => {
      flies.dispose();
      drift.dispose();
      fish.dispose();
      this.rituals?.dispose();
      this.rituals = null;
      this.keptLights?.dispose();
      this.keptLights = null;
    });
    await ctx.yieldFrame();

    // Stage 10: interactables (lanterns, boat, skipping stones, telescope, wind chime, shore bench)
    this.addBuild(createStarlakeProps(layout, { sky: sky.uniforms, lake, ripples, sit: ctx.sit, isSitting: ctx.isSitting }));
    await ctx.yieldFrame();

    // Stage 11: clutter by the boathouse
    const clutter = buildStarlakeClutter(layout);
    this.scene.add(seasonalize(clutter.mesh, 'snowcap', su));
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
