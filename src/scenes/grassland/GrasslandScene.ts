import * as THREE from 'three';
import type { Ambience } from '../../audio/AmbienceDirector';
import type { SoundKit } from '../../audio/kit';
import type { Surface } from '../../audio/sfxLibrary';
import { LIGHTING, RENDER, WORLD } from '../../config';
import type { FrameContext, GameScene, SceneContext, SpawnPoint, StillPose } from '../../core/GameScene';
import type { Interactable } from '../../interact/Interactable';
import { PhysicsWorld } from '../../physics/PhysicsWorld';
import type { PlayerController } from '../../player/PlayerController';
import { buildWoodenBench, createSeat } from '../../player/Seat';
import { disposeObject3D } from '../../render/dispose';
import { currentSeason } from '../../core/season';
import { createSeasonalPaintedMaterial } from '../../render/seasonalPainted';
import { precompile } from '../../render/precompile';
import { followShadow } from '../../render/shadowFollow';
import { createLightShafts } from '../../render/sunShafts';
import {
  DAY_CYCLE_SECONDS,
  INITIAL_DAY_PHASE,
  createTimeSample,
  liveLightUniforms,
  sampleGrasslandTime,
} from '../../render/timeOfDay';
import { stillCameraPose } from '../../ui/still';
import { Castle } from './castle/Castle';
import { createClouds } from './clouds';
import { type Flowers, createFlowers } from './flowers';
import { type GrassField, createGrassField } from './grass';
import { type MountainRange, createMountainRange } from './mountains';
import { type Props, createProps } from './props';
import { HORIZON_COLOR, SUN_DIRECTION, createSky } from './sky';
import { createGrasslandAmbience } from './sound';
import { createSeasonDrift } from './seasonDrift';
import { createSunshower } from './sunshower';
import { buildTerrainMesh, createHeightFn, sampleHeightGrid } from './terrain';
import { createButterflies, createSkyBirds } from '../world/creatures';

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
  private hemi?: THREE.HemisphereLight;
  private sky?: ReturnType<typeof createSky>;
  private clouds?: ReturnType<typeof createClouds>;
  private mountains?: MountainRange;
  private shafts?: ReturnType<typeof createLightShafts>;
  private butterflies?: ReturnType<typeof createButterflies>;
  private skyBirds?: ReturnType<typeof createSkyBirds>;
  private sunshower?: ReturnType<typeof createSunshower>;
  private drift?: ReturnType<typeof createSeasonDrift>;
  private grass?: GrassField;
  private foregroundFlowers?: Flowers;
  private props?: Props;
  private _castle?: Castle;
  private dayPhase = INITIAL_DAY_PHASE;
  private waitTargetPhase: number | null = null;
  private readonly timeSample = createTimeSample();
  private reducedMotion = false;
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
    this.mountains = createMountainRange();
    this.scene.add(this.sky.mesh, this.clouds.group, this.mountains.group);

    this.hemi = new THREE.HemisphereLight(LIGHTING.hemiSky, LIGHTING.hemiGround, LIGHTING.hemiIntensity);
    this.scene.add(this.hemi);
    const sun = createSunLight();
    this.sun = sun;
    this.scene.add(sun, sun.target);

    // V2: sweeping golden afternoon sun shafts descending beyond the meadow hills (1 draw call).
    this.shafts = createLightShafts(
      'grassland-sun-shafts',
      [
        { origin: [145, 118, -145], direction: [-0.72, -0.56, 0.25], length: 175, widthTop: 18, widthBottom: 46, phase: 0.1 },
        { origin: [120, 112, -55], direction: [-0.72, -0.56, 0.25], length: 168, widthTop: 16, widthBottom: 42, phase: 0.45 },
        { origin: [85, 108, -210], direction: [-0.72, -0.56, 0.25], length: 172, widthTop: 20, widthBottom: 48, phase: 0.78 },
      ],
      0xffe6b6,
      0.16,
    );
    this.scene.add(this.shafts.mesh);
    this.applyTimeOfDay(this.dayPhase);
    await ctx.yieldFrame?.();

    this.scene.add(
      buildTerrainMesh(
        heightAt,
        WORLD.terrainSize,
        WORLD.terrainSegments,
        createSeasonalPaintedMaterial('ground', { vertexColors: true }),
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

    // Meadow viewing bench beside the spawn clearing, angled gently toward the castle's walking route (W4).
    const bx = -5.2;
    const bz = -7.5;
    const by = heightAt(bx, bz);
    const benchYaw = -0.22;
    const bench = buildWoodenBench({
      name: 'grassland-bench',
      x: bx,
      y: by,
      z: bz,
      yaw: benchYaw,
      length: 1.7,
    });
    this.scene.add(bench.mesh);
    physics.addBox(
      { x: bench.collider.center[0], y: bench.collider.center[1], z: bench.collider.center[2] },
      { x: bench.collider.size[0] / 2, y: bench.collider.size[1] / 2, z: bench.collider.size[2] / 2 },
      bench.collider.rotY ?? 0,
    );
    const benchSeat = createSeat({
      id: 'grassland-meadow',
      object: bench.mesh,
      seatPos: new THREE.Vector3(bx, by + 0.46, bz),
      yaw: benchYaw,
      pitch: 0.03,
      standPos: new THREE.Vector3(bx - Math.sin(benchYaw) * 1.05, heightAt(bx - Math.sin(benchYaw) * 1.05, bz - Math.cos(benchYaw) * 1.05), bz - Math.cos(benchYaw) * 1.05),
      onSit: ctx.sit,
      isSitting: ctx.isSitting,
    });
    this._interactables = [this._castle.door, benchSeat];

    this.props = createProps(heightAt, WORLD.seed);
    this.scene.add(this.props.group);
    for (const c of this.props.colliders) {
      if (c.kind === 'box') physics.addBox(c.center, c.halfExtents, c.rotationY ?? 0);
      else physics.addCylinder(c.center, c.radius, c.halfHeight);
    }

    // E2 + V6: foreground wildflower ribbons framing the first-eye gaze and meadow bench (keeps central walk clear).
    this.foregroundFlowers = createFlowers(
      heightAt,
      [
        { x: -5.2, z: -6.2, radius: 3.8, count: 95 },
        { x: 5.5, z: -8.5, radius: 4.2, count: 110 },
        { x: -8.8, z: -13.5, radius: 4.5, count: 110 },
        { x: 3.2, z: 21.0, radius: 4.2, count: 105 },
        { x: 12.2, z: 18.5, radius: 4.4, count: 110 },
      ],
      WORLD.seed + 77,
      { seasonal: true },
    );
    this.scene.add(this.foregroundFlowers.group);

    // L2: meadow butterflies around foreground wildflowers + distant gliding sky birds (2 draw calls total)
    this.butterflies = createButterflies(
      [
        { x: -5.2, z: -6.2 },
        { x: 5.5, z: -8.5 },
        { x: -8.8, z: -13.5 },
        { x: 3.2, z: 21.0 },
      ],
      heightAt,
      WORLD.seed,
    );
    this.skyBirds = createSkyBirds(WORLD.seed);
    // L4: occasional warm sunshower & pastel watercolour rainbow
    this.sunshower = createSunshower(WORLD.seed);
    // L6: blossom petals, turning leaves or light snow drifting through the air, by season.
    this.drift = createSeasonDrift(WORLD.seed);
    this.scene.add(this.butterflies.mesh, this.skyBirds.mesh, this.sunshower.group, this.drift.points);

    // Fill every grass chunk around spawn now (about 90 ms), behind the loading fade.
    await ctx.yieldFrame?.();
    const spawnPos = this.getSpawn(spawnId).position;
    this.grass.prefill(spawnPos);
    followShadow(sun, spawnPos, this.timeSample.sunDir);

    await precompile(ctx.renderer, this.scene, ctx.camera, ctx.renderTarget);
  }

  /** Applies V1 time-of-day keyframes to sky, fog, sun, hemisphere light, clouds, mountains and shafts. */
  private applyTimeOfDay(phase: number): void {
    const s = sampleGrasslandTime(phase, this.timeSample);
    // L6: the season tints the hour (cooler winter light, a warmer autumn sky, snowier far ridges).
    const season = currentSeason();
    s.horizon.multiply(season.horizonMul);
    s.zenith.multiply(season.zenithMul);
    s.sunColor.multiply(season.sunColorMul);
    s.sunIntensity *= season.sunIntensityMul;
    s.cirrus *= season.cirrusMul;
    s.mountainNear.lerp(season.mountainTint, season.mountainMix);
    s.mountainFar.lerp(season.mountainTint, season.mountainMix * 0.8);
    // Recolour in place: this runs every frame, so no new Color per frame.
    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(s.horizon);
    else this.scene.background = s.horizon.clone();
    if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.copy(s.horizon);
    if (this.sky) {
      (this.sky.uniforms.uHorizon.value as THREE.Color).copy(s.horizon);
      (this.sky.uniforms.uZenith.value as THREE.Color).copy(s.zenith);
      (this.sky.uniforms.uSunGlow.value as THREE.Color).copy(s.sunGlow);
      (this.sky.uniforms.uSunDir.value as THREE.Vector3).copy(s.sunDir);
      this.sky.uniforms.uStars.value = s.stars;
      this.sky.uniforms.uCirrus.value = s.cirrus;
    }
    if (this.sun) {
      this.sun.color.copy(s.sunColor);
      this.sun.intensity = s.sunIntensity;
    }
    if (this.hemi) {
      this.hemi.color.copy(s.hemiSky);
      this.hemi.groundColor.copy(s.hemiGround);
      this.hemi.intensity = s.hemiIntensity;
    }
    this.clouds?.setTint(s.cloudTint);
    this.mountains?.setPalette(s.mountainNear, s.mountainFar, s.horizon);
    if (this.shafts) {
      this.shafts.setColor(s.sunGlow);
      this.shafts.setOpacity(this.reducedMotion ? 0 : s.shaftOpacity * 0.45);
    }
    liveLightUniforms.uLiveSunDir.value.copy(s.sunDir);
    liveLightUniforms.uLiveSunColor.value.copy(s.sunColor);
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (this.shafts) {
      this.shafts.setOpacity(reduced ? 0 : this.timeSample.shaftOpacity * 0.45);
    }
  }

  setTimeOfDay(t: number): void {
    this.dayPhase = ((t % 1) + 1) % 1;
    this.waitTargetPhase = null;
    this.applyTimeOfDay(this.dayPhase);
  }

  /** H4: gently accelerates time toward the next luminous sunset (0.41) or dawn sunrise (0.89). */
  waitForNextGlow(): void {
    const sunset = 0.41;
    const sunrise = 0.89;
    // A glow you are already sitting in (or just past) is not the one to wait for: aim at the following one.
    const ahead = (target: number) => {
      const d = (target - this.dayPhase + 1) % 1;
      return d < 0.03 ? d + 1 : d;
    };
    this.waitTargetPhase = ahead(sunset) < ahead(sunrise) ? sunset : sunrise;
  }

  /** Current day phase in [0, 1) (M2 remembers it between visits). */
  getTimeOfDay(): number {
    return this.dayPhase;
  }

  setWeather(mode: 'auto' | 'clear' | 'sunshower' | 'rainbow'): void {
    this.sunshower?.setMode(mode);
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
      __setTimeOfDay: (t: number) => {
        this.setTimeOfDay(t);
        return this.dayPhase;
      },
      __setWeather: (mode: 'auto' | 'clear' | 'sunshower' | 'rainbow') => {
        this.setWeather(mode);
        return mode;
      },
    };
  }

  update(frame: FrameContext): void {
    if (this.waitTargetPhase !== null) {
      const rem = (this.waitTargetPhase - this.dayPhase + 1) % 1;
      const step = frame.dt * 0.022; // gentle ~12-21 s glide toward sunrise/sunset
      if (rem <= step) {
        this.dayPhase = this.waitTargetPhase;
        this.waitTargetPhase = null;
      } else {
        this.dayPhase = (this.dayPhase + step) % 1;
      }
    } else {
      this.dayPhase = (this.dayPhase + frame.dt / DAY_CYCLE_SECONDS) % 1;
    }
    this.applyTimeOfDay(this.dayPhase);
    this.sky?.update(frame.elapsed);
    const cloudWind = frame.wind ? 0.8 + 0.45 * frame.wind.macro : 1;
    this.clouds?.update(frame.dt, cloudWind);
    this.shafts?.update(frame.elapsed);
    const season = currentSeason();
    if (this.butterflies) {
      this.butterflies.mesh.count = Math.round(this.butterflies.capacity * Math.min(1, season.butterflies));
      this.butterflies.mesh.visible = this.butterflies.mesh.count > 0;
      if (this.butterflies.mesh.visible) this.butterflies.update(frame.elapsed);
    }
    this.skyBirds?.setSeason(season.skyBirds, season.geese);
    this.skyBirds?.update(frame.elapsed);
    this.sunshower?.update(frame.elapsed, frame.camera.position, this.reducedMotion, season.showers);
    this.drift?.update(
      frame.elapsed,
      frame.camera.position,
      { petals: season.petalFall, leaves: season.leafFall, snow: season.snowFall },
      {
        wind: frame.wind?.macro ?? 0.5,
        light: 0.3 + 0.7 * Math.min(1, this.timeSample.sunIntensity / 3.9),
        reducedMotion: this.reducedMotion,
      },
    );
    this.grass?.update(frame.elapsed, frame.player);
    this.foregroundFlowers?.update(frame.elapsed);
    this.props?.update(frame.elapsed);
    this._castle?.update(frame.dt, frame.elapsed, frame.player);
    if (this.sun) followShadow(this.sun, frame.player, this.timeSample.sunDir);
  }

  dispose(): void {
    // Castle first: it removes its kinematic bodies while the physics world is still alive.
    this._castle?.dispose();
    this._castle = undefined;
    this._interactables = [];
    // Grass first: it removes its pooled chunk meshes and frees the shared geometry and material once.
    this.grass?.dispose();
    this.foregroundFlowers?.dispose();
    this.butterflies?.dispose();
    this.skyBirds?.dispose();
    this.sunshower?.dispose();
    this.drift?.dispose();
    this.mountains?.dispose();
    this.shafts?.dispose();
    this.props?.dispose();
    disposeObject3D(this.scene);
    this._physics?.dispose();
  }
}
