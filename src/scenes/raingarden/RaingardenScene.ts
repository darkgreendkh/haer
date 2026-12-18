import * as THREE from 'three';
import { RAINGARDEN } from '../../config';
import type { SceneContext } from '../../core/GameScene';
import { activeComfort } from '../../core/settings';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import { seasonalize } from '../../render/seasonalPainted';
import { createSeasonDrift } from '../grassland/seasonDrift';
import { createSky } from '../grassland/sky';
import { WORLD_DIAL } from '../interior/magicDoorState';
import { createShelteredBird } from '../world/creatures';
import { RippleRings } from '../world/ripples';
import { WorldScene } from '../world/WorldScene';
import { createWorldSeason } from '../world/worldSeason';
import { addHeightfield } from '../world/terrain';
import {
  TERRAIN_SAMPLES,
  TERRAIN_SIZE,
  buildFlowerBeds,
  buildGardenTerrain,
  buildHedgeTufts,
  buildPathsAndPond,
  buildRoseArch,
  buildShed,
  buildTreeline,
  buildShrubs,
  buildTrees,
  buildWallsAndHedges,
} from './garden';
import { buildGreenhousePlants, createGreenhouse } from './greenhouse';
import { FOG_FAR, FOG_NEAR, GRAVEL_HALF_WIDTH, createRaingardenLayout } from './layout';
import { buildRaingardenClutter, createRaingardenProps } from './props';
import { createRain } from './rain';
import { RAINGARDEN_SEASON, RAINGARDEN_SURFACE } from './season';
import { createRaingardenAmbience } from './sound';
import { FOG_COLOR, createGardenWater, createSplashes } from './water';

/** Overcast light from high above, a little from the south-east. */
const KEY_DIR = new THREE.Vector3(0.3, 1, -0.35).normalize();
const HORIZON = new THREE.Color(0xb7c0c6);
const ZENITH = new THREE.Color(0x8d99a6);

const GEM_COLOR = WORLD_DIAL.find((w) => w.id === 'raingarden')!.color;

/** 雨中花园: a walled garden in gentle rain, a glass greenhouse, puddles on the paths, a pond, a shed with the return door. */
export class RaingardenScene extends WorldScene {
  readonly id = 'raingarden';

  protected async build(ctx: SceneContext, physics: PhysicsWorld): Promise<void> {
    // Stage 1: layout
    const layout = createRaingardenLayout(RAINGARDEN.seed);
    this.places = layout.paths;
    this.ambience = (kit) => createRaingardenAmbience(kit, layout);
    this.ground = (p) => {
      if (layout.isSheltered(p)) return 'stone';
      if (layout.puddles.some((d) => Math.hypot(p.x - d.center[0], p.z - d.center[1]) <= d.radius)) return 'puddle';
      return layout.gravelDistance(p.x, p.z) <= GRAVEL_HALF_WIDTH ? 'gravel' : 'grass';
    };
    this.stillTarget = new THREE.Vector3(0, 2.2, 0);
    // L6: the garden's own season (blossom, turning trees, sleet and wet snow), following the calendar.
    const season = createWorldSeason('raingarden', RAINGARDEN_SURFACE, RAINGARDEN_SEASON);
    const su = season.uniforms;
    await ctx.yieldFrame();

    // Stage 2: overcast sky, grey-green fog, soft light
    const background = FOG_COLOR.clone();
    const fog = new THREE.Fog(FOG_COLOR.clone(), FOG_NEAR, FOG_FAR);
    this.scene.background = background;
    this.scene.fog = fog;
    const hemi = new THREE.HemisphereLight(0xb9c6d2, 0x55654a, 1.0);
    this.scene.add(hemi);
    const key = this.addKeyLight({ color: 0xdfe6ee, intensity: 1.6, direction: KEY_DIR });
    const sky = createSky({
      horizon: HORIZON,
      zenith: ZENITH,
      glowColor: new THREE.Color(0x000000),
      glowDir: KEY_DIR,
      discRadius: 0,
      stars: 0,
      wash: 1.4,
    });
    this.scene.add(sky.mesh);
    this.onUpdate((frame) => sky.update(frame.elapsed));
    await ctx.yieldFrame();

    // Stage 3: terrain
    this.scene.add(seasonalize(buildGardenTerrain(layout), 'ground', su));
    await ctx.yieldFrame();

    // Stage 4: gravel paths, the pond's coping, walls, hedges and the treeline beyond them
    const walls = buildWallsAndHedges(layout);
    seasonalize(walls.getObjectByName('raingarden-wall')!, 'snowcap', su);
    seasonalize(walls.getObjectByName('raingarden-hedge')!, 'evergreen', su);
    const treeline = buildTreeline(RAINGARDEN.seed);
    this.scene.add(buildPathsAndPond(layout), walls, treeline);
    await ctx.yieldFrame();

    // Stage 5: leafy clumps on the hedge
    this.scene.add(seasonalize(buildHedgeTufts(layout), 'evergreen', su));
    await ctx.yieldFrame();

    // Stage 6: flowers in the beds, the borders along the paths and the drifts on the lawns
    const beds = buildFlowerBeds(layout, su);
    seasonalize(beds.edging, 'snowcap', su);
    seasonalize(beds.boxEdging, 'evergreen', su);
    this.scene.add(beds.flowers.group, beds.edging, beds.boxEdging);
    this.onUpdate((frame) => beds.flowers.update(frame.elapsed));
    this.onDispose(() => beds.flowers.dispose());
    await ctx.yieldFrame();

    // Stage 7: trees
    this.scene.add(seasonalize(buildTrees(layout), 'foliage', su));
    await ctx.yieldFrame();

    // Stage 8: flowering shrubs (their blossoms are spring and summer's only)
    const shrubs = seasonalize(buildShrubs(layout), 'foliage', su);
    const shrubBlossoms = shrubs.getObjectByName('raingarden-blossoms');
    this.scene.add(shrubs);
    await ctx.yieldFrame();

    // Stage 9: the rose arch
    this.scene.add(seasonalize(buildRoseArch(layout), 'foliage', su));
    await ctx.yieldFrame();

    // Stage 10: the shed
    const shed = buildShed(layout);
    this.scene.add(seasonalize(shed.group, 'snowcap', su));
    await ctx.yieldFrame();

    // Stage 11: the greenhouse and its door
    const greenhouse = createGreenhouse(layout, physics);
    // A remote frame's player is the other side's, mapped through the portal: not here, so no door clearance.
    this.onUpdate((frame) => { if (!frame.remote) greenhouse.setPlayer(frame.player); });
    this.addBuild(greenhouse);
    await ctx.yieldFrame();

    // Stage 12: planting benches, pots, tropical plants, and the player's own growing flower pot (M5)
    const furnishings = buildGreenhousePlants(layout);
    this.scene.add(furnishings.group);
    this.addColliders(furnishings.colliders);
    for (const it of furnishings.interactables) this.addInteractable(it);
    await ctx.yieldFrame();

    // Stage 13: pond and puddles, footstep splashes, and calm breathing pond ripples when seated (H1)
    const ripples = new RippleRings(RAINGARDEN.ripples);
    const water = createGardenWater(layout, sky.uniforms, ripples);
    const splashes = createSplashes(layout, ripples);
    let lastBreathPhase = 0;
    this.scene.add(water.group);
    this.onUpdate((frame) => {
      water.update(frame.elapsed);
      if (!frame.remote) {
        splashes.update(frame.dt, frame.player);
        const b = frame.breath;
        if (b && b.active > 0.4) {
          // Spawn a soft pond ripple right as each slow 10 s breath crests.
          if (lastBreathPhase < 0.45 && b.phase >= 0.45) {
            ripples.spawn(layout.pond.center[0], layout.pond.center[1], 0.75);
          }
          lastBreathPhase = b.phase;
        } else {
          lastBreathPhase = 0;
        }
      }
    });
    this.onDispose(() => water.dispose());
    await ctx.yieldFrame();

    // Stage 14: interactables (roof vent, branches, lily pad, birdhouse, pinwheel, garden lamps, eave bench)
    this.addBuild(createRaingardenProps(layout, ripples, { sit: ctx.sit, isSitting: ctx.isSitting }));
    await ctx.yieldFrame();

    // Stage 15: clutter that does nothing (bench, boots, umbrella, watering can, wheelbarrow, pots) + sheltered songbird (L2)
    const clutter = buildRaingardenClutter(layout);
    this.scene.add(seasonalize(clutter.mesh, 'snowcap', su));
    this.addColliders(clutter.colliders);
    const zFront = layout.shed.center[2] + layout.shed.size[2] / 2;
    const birdX = layout.returnDoor.position[0] + 2.35;
    const shelteredBird = createShelteredBird(new THREE.Vector3(birdX, layout.heightAt(birdX, zFront + 0.25), zFront + 0.25), -0.45);
    this.scene.add(shelteredBird.group);
    this.onUpdate((frame) => shelteredBird.update(frame.elapsed));
    this.onDispose(() => shelteredBird.dispose());
    await ctx.yieldFrame();

    // Stage 16: rain, kept out of the greenhouse (stepped boxes following its gable)
    const rain = createRain(layout.greenhouse.shelters);
    // L6: petals, turning leaves or wet flakes drifting with the rain (never inside the greenhouse).
    const drift = createSeasonDrift(RAINGARDEN.seed, { name: 'raingarden-season-drift', shelters: layout.greenhouse.shelters });
    this.scene.add(rain.mesh, drift.points);
    const look = season.look;
    const baseHemiSky = hemi.color.clone();
    const baseKey = key.intensity;
    const baseHorizon = HORIZON.clone();
    const baseZenith = ZENITH.clone();
    this.onUpdate((frame) => {
      if (season.refresh()) {
        background.copy(FOG_COLOR).multiply(look.sky);
        fog.color.copy(background);
        (sky.uniforms.uHorizon.value as THREE.Color).copy(baseHorizon).multiply(look.sky);
        (sky.uniforms.uZenith.value as THREE.Color).copy(baseZenith).multiply(look.sky);
        hemi.color.copy(baseHemiSky).multiply(look.sky);
        key.intensity = baseKey * look.light;
        (treeline.material as THREE.MeshBasicMaterial).color.copy(look.treeline);
        if (shrubBlossoms) shrubBlossoms.visible = look.shrubBloom > 0.5;
      }
      rain.update(frame.elapsed, frame.camera.position, look.rain);
      drift.update(
        frame.elapsed,
        frame.camera.position,
        { petals: look.petals, leaves: look.leaves, snow: look.snow },
        { wind: frame.wind?.macro ?? 0.5, light: 0.62, reducedMotion: activeComfort.reducedMotion },
      );
    });
    this.onDispose(() => {
      rain.dispose();
      drift.dispose();
    });
    await ctx.yieldFrame();

    // Stage 17: physics
    addHeightfield(physics, layout.heightAt, TERRAIN_SIZE, TERRAIN_SAMPLES);
    this.addColliders(layout.colliders);
    this.addColliders(shed.colliders);
    physics.addBoundaryWall(72, 40);
    await ctx.yieldFrame();

    // Stage 18: the return door; the hall's warm light spills onto the wet path while it is open
    this.addReturnDoor({ anchor: layout.returnDoor, gemColor: GEM_COLOR, spill: { color: 0xffe2b0, maxIntensity: 1.5 } });
  }
}
